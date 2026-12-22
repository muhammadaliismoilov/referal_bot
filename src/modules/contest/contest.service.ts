import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { GrammyError } from 'grammy';
import { IsNull, Not, QueryFailedError, Repository } from 'typeorm';
import { ContestEntity, ParticipantEntity } from '../../database/entities';
import { ContestPrize } from '../../database/entities/contest.entity';
import {
  ContestStatus,
  ParticipantStatus,
} from '../../database/enums/database.enums';
import { SubscriptionService } from '../subscription/subscription.service';
import { ReferralService } from '../referral/referral.service';

const PG_UNIQUE_VIOLATION = '23505';
const MAX_CHECK_RETRIES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class ContestService {
  private readonly logger = new Logger(ContestService.name);
  private readonly finishingIds = new Set<number>();

  constructor(
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
    private readonly subscriptionService: SubscriptionService,
    private readonly referralService: ReferralService,
  ) {}

  async getActiveContest(): Promise<ContestEntity | null> {
    return this.contestRepo.findOne({ where: { status: ContestStatus.ACTIVE } });
  }

  async getLatestContest(): Promise<ContestEntity | null> {
    return this.contestRepo.findOne({ where: {}, order: { id: 'DESC' } });
  }

  async getInspectableContest(): Promise<ContestEntity | null> {
    const active = await this.getActiveContest();
    if (active) {
      return active;
    }
    return this.getLatestContest();
  }

  async createDraftContest(
    startsAt: Date,
    endsAt: Date,
    minForMoney = 0,
    minForBook = 0,
    prizes: ContestPrize[] = [],
  ): Promise<ContestEntity> {
    const contest = this.contestRepo.create({
      status: ContestStatus.DRAFT,
      startsAt,
      endsAt,
      minForMoney,
      minForBook,
      prizes: [...prizes].sort((a, b) => a.place - b.place),
    });
    return this.contestRepo.save(contest);
  }

  async activateContest(contestId: number): Promise<boolean> {
    const existingActive = await this.getActiveContest();
    if (existingActive) {
      return false;
    }

    try {
      const res = await this.contestRepo
        .createQueryBuilder()
        .update(ContestEntity)
        .set({ status: ContestStatus.ACTIVE })
        .where('id = :id AND status = :draft', {
          id: contestId,
          draft: ContestStatus.DRAFT,
        })
        .execute();

      return (res.affected ?? 0) > 0;
    } catch (err) {
      if (
        err instanceof QueryFailedError &&
        (err.driverError as { code?: string } | undefined)?.code ===
          PG_UNIQUE_VIOLATION
      ) {
        return false;
      }
      throw err;
    }
  }

  private async checkSubscriptionsWithRetry(userId: string) {
    for (let attempt = 0; attempt <= MAX_CHECK_RETRIES; attempt++) {
      try {
        return await this.subscriptionService.checkUserSubscriptions(userId);
      } catch (err) {
        if (
          err instanceof GrammyError &&
          err.error_code === 429 &&
          attempt < MAX_CHECK_RETRIES
        ) {
          const retryAfter = err.parameters?.retry_after ?? 1;
          await sleep(retryAfter * 1000);
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Unreachable retry loop for user=${userId}`);
  }

  /**
   * Transitions contest: active -> checking -> finished.
   * 1. Finalizes pending referrals with confirm_after <= ends_at.
   * 2. Re-checks all confirmed referrals across active channels.
   * 3. Freezes results (finished).
   */
  async getCheckingContest(): Promise<ContestEntity | null> {
    return this.contestRepo.findOne({
      where: { status: ContestStatus.CHECKING },
      order: { id: 'ASC' },
    });
  }

  async finishContest(contestId: number): Promise<{
    started: boolean;
    confirmedPending: number;
    cancelledConfirmed: number;
  }> {
    if (this.finishingIds.has(contestId)) {
      return { started: false, confirmedPending: 0, cancelledConfirmed: 0 };
    }

    const lockRes = await this.contestRepo
      .createQueryBuilder()
      .update(ContestEntity)
      .set({ status: ContestStatus.CHECKING })
      .where('id = :id AND status = :active', {
        id: contestId,
        active: ContestStatus.ACTIVE,
      })
      .execute();

    if ((lockRes.affected ?? 0) === 0) {
      return { started: false, confirmedPending: 0, cancelledConfirmed: 0 };
    }

    return this.runContestChecking(contestId);
  }

  async resumeCheckingContest(contestId: number): Promise<{
    started: boolean;
    confirmedPending: number;
    cancelledConfirmed: number;
  }> {
    if (this.finishingIds.has(contestId)) {
      return { started: false, confirmedPending: 0, cancelledConfirmed: 0 };
    }

    const checking = await this.contestRepo.findOne({
      where: { id: contestId, status: ContestStatus.CHECKING },
    });
    if (!checking) {
      return { started: false, confirmedPending: 0, cancelledConfirmed: 0 };
    }

    this.logger.warn(`Resuming interrupted checking contest #${contestId}`);
    return this.runContestChecking(contestId);
  }

  private async runContestChecking(contestId: number): Promise<{
    started: boolean;
    confirmedPending: number;
    cancelledConfirmed: number;
  }> {
    this.finishingIds.add(contestId);
    try {
      const contest = await this.contestRepo.findOneByOrFail({ id: contestId });

      // Step 1: Finalize pending referrals with confirm_after <= ends_at
      const pendingList = await this.participantRepo
        .createQueryBuilder('p')
        .where('p.contest_id = :contestId', { contestId })
        .andWhere('p.status = :pending', { pending: ParticipantStatus.PENDING })
        .andWhere('p.confirm_after IS NOT NULL')
        .andWhere('p.confirm_after <= :endsAt', { endsAt: contest.endsAt })
        .andWhere('p.is_banned = false')
        .andWhere('p.was_member_before = false')
        .andWhere('p.referrer_id IS NOT NULL')
        .getMany();

      let confirmedPending = 0;
      for (const p of pendingList) {
        try {
          const subCheck = await this.checkSubscriptionsWithRetry(p.userId);
          if (subCheck.allSubscribed) {
            const ok = await this.referralService.confirmPendingReferral(
              contestId,
              p.userId,
            );
            if (ok) confirmedPending++;
          } else {
            await this.referralService.cancelPendingOnCheck(contestId, p.userId);
          }
        } catch (err) {
          this.logger.warn(
            `Checking pending failed for user=${p.userId}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }

      // Step 2: Re-verify all confirmed referrals
      const confirmedList = await this.participantRepo.find({
        where: {
          contestId,
          status: ParticipantStatus.CONFIRMED,
          isBanned: false,
          referrerId: Not(IsNull()),
        },
      });

      let cancelledConfirmed = 0;
      for (const p of confirmedList) {
        try {
          const subCheck = await this.checkSubscriptionsWithRetry(p.userId);
          if (!subCheck.allSubscribed) {
            const cancelled = await this.referralService.cancelOnLeave(
              contestId,
              p.userId,
            );
            if (cancelled) cancelledConfirmed++;
          }
        } catch (err) {
          this.logger.warn(
            `Re-checking confirmed failed for user=${p.userId}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }

      // Cancel any remaining pending referrals whose confirm_after > ends_at
      await this.participantRepo
        .createQueryBuilder()
        .update(ParticipantEntity)
        .set({
          status: ParticipantStatus.CANCELLED,
          confirmAfter: null,
        })
        .where('contest_id = :contestId AND status = :pending', {
          contestId,
          pending: ParticipantStatus.PENDING,
        })
        .execute();

      // Step 3: Freeze contest
      await this.contestRepo
        .createQueryBuilder()
        .update(ContestEntity)
        .set({ status: ContestStatus.FINISHED })
        .where('id = :id AND status = :checking', {
          id: contestId,
          checking: ContestStatus.CHECKING,
        })
        .execute();

      return { started: true, confirmedPending, cancelledConfirmed };
    } finally {
      this.finishingIds.delete(contestId);
    }
  }
}
