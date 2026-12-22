import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from '@grammyjs/nestjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Bot } from 'grammy';
import { Repository } from 'typeorm';
import {
  ChannelEntity,
  ContestEntity,
  ParticipantEntity,
} from '../../database/entities';
import {
  ContestStatus,
  ParticipantStatus,
} from '../../database/enums/database.enums';
import { SubscriptionService } from '../subscription/subscription.service';
import { RolesService } from '../../auth/roles.service';
import { RedisService } from '../../redis/redis.service';
import { UZ_TEXTS } from '../../common/texts/uz';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ReferralService {
  private readonly logger = new Logger(ReferralService.name);
  private readonly surgeThreshold: number;
  private readonly surgeWindowMinutes: number;

  constructor(
    @InjectBot() private readonly bot: Bot,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,
    @InjectRepository(ChannelEntity)
    private readonly channelRepo: Repository<ChannelEntity>,
    private readonly subscriptionService: SubscriptionService,
    private readonly rolesService: RolesService,
    private readonly redis: RedisService,
    configService: ConfigService,
  ) {
    this.surgeThreshold = configService.get<number>('antiCheat.surgeThreshold', 15);
    this.surgeWindowMinutes = configService.get<number>(
      'antiCheat.surgeWindowMinutes',
      60,
    );
  }

  /**
   * Transitions a participant from 'new' or 'cancelled' to 'pending' with 24h timer
   * when they are subscribed to all mandatory channels and eligible for referral counting.
   */
  async activatePendingIfEligible(
    contestId: number,
    userId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const confirmAfter = new Date(now.getTime() + TWENTY_FOUR_HOURS_MS);

    const result = await this.participantRepo
      .createQueryBuilder()
      .update(ParticipantEntity)
      .set({
        status: ParticipantStatus.PENDING,
        confirmAfter,
        confirmedAt: null,
      })
      .where(
        'contest_id = :contestId AND user_id = :userId ' +
          'AND status IN (:...allowedStatuses) ' +
          'AND captcha_passed = true ' +
          'AND was_member_before = false ' +
          'AND is_banned = false ' +
          'AND referrer_id IS NOT NULL',
        {
          contestId,
          userId,
          allowedStatuses: [ParticipantStatus.NEW, ParticipantStatus.CANCELLED],
        },
      )
      .execute();

    return (result.affected ?? 0) > 0;
  }

  /**
   * Cancels a pending or confirmed referral when the invited user leaves a mandatory channel
   * before the contest ends.
   */
  async cancelOnLeave(contestId: number, userId: string): Promise<boolean> {
    const result = await this.participantRepo
      .createQueryBuilder()
      .update(ParticipantEntity)
      .set({
        status: ParticipantStatus.CANCELLED,
        confirmAfter: null,
      })
      .where(
        'contest_id = :contestId AND user_id = :userId AND status IN (:...statuses)',
        {
          contestId,
          userId,
          statuses: [ParticipantStatus.PENDING, ParticipantStatus.CONFIRMED],
        },
      )
      .execute();

    return (result.affected ?? 0) > 0;
  }

  /**
   * Atomically confirms a pending referral using a conditional UPDATE.
   */
  async confirmPendingReferral(
    contestId: number,
    userId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const result = await this.participantRepo
      .createQueryBuilder()
      .update(ParticipantEntity)
      .set({
        status: ParticipantStatus.CONFIRMED,
        confirmedAt: now,
      })
      .where(
        'contest_id = :contestId AND user_id = :userId AND status = :pending',
        {
          contestId,
          userId,
          pending: ParticipantStatus.PENDING,
        },
      )
      .execute();

    return (result.affected ?? 0) > 0;
  }

  async cancelPendingOnCheck(contestId: number, userId: string): Promise<boolean> {
    const result = await this.participantRepo
      .createQueryBuilder()
      .update(ParticipantEntity)
      .set({
        status: ParticipantStatus.CANCELLED,
        confirmAfter: null,
      })
      .where(
        'contest_id = :contestId AND user_id = :userId AND status = :pending',
        {
          contestId,
          userId,
          pending: ParticipantStatus.PENDING,
        },
      )
      .execute();

    return (result.affected ?? 0) > 0;
  }

  /**
   * Processes all due pending referrals for a given contest (or the active contest).
   * Only referrals with confirm_after <= NOW() AND confirm_after <= contest.endsAt are eligible.
   * If Telegram API throws an error, status is left unchanged for retry on the next run.
   */
  async processDuePendingReferrals(targetContest?: ContestEntity): Promise<{
    confirmed: number;
    cancelled: number;
    retriedLater: number;
  }> {
    const contest =
      targetContest ??
      (await this.contestRepo.findOne({
        where: { status: ContestStatus.ACTIVE },
      }));

    if (!contest) {
      return { confirmed: 0, cancelled: 0, retriedLater: 0 };
    }

    const dueParticipants = await this.participantRepo
      .createQueryBuilder('p')
      .where('p.contest_id = :contestId', { contestId: contest.id })
      .andWhere('p.status = :pending', { pending: ParticipantStatus.PENDING })
      .andWhere('p.confirm_after IS NOT NULL')
      .andWhere('p.confirm_after <= :now', { now: new Date() })
      .andWhere('p.confirm_after <= :endsAt', { endsAt: contest.endsAt })
      .andWhere('p.is_banned = false')
      .andWhere('p.was_member_before = false')
      .andWhere('p.referrer_id IS NOT NULL')
      .getMany();

    let confirmed = 0;
    let cancelled = 0;
    let retriedLater = 0;

    for (const participant of dueParticipants) {
      try {
        const subCheck = await this.subscriptionService.checkUserSubscriptions(
          participant.userId,
        );

        if (subCheck.allSubscribed) {
          const didConfirm = await this.confirmPendingReferral(
            contest.id,
            participant.userId,
            new Date(),
          );
          if (didConfirm) {
            confirmed++;
            if (participant.referrerId) {
              await this.checkReferralSurge(
                contest.id,
                participant.referrerId,
              );
            }
          }
        } else {
          const didCancel = await this.cancelPendingOnCheck(
            contest.id,
            participant.userId,
          );
          if (didCancel) {
            cancelled++;
          }
        }
      } catch (err) {
        retriedLater++;
        this.logger.warn(
          `Telegram check failed during 24h cron for user=${participant.userId}, will retry later: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return { confirmed, cancelled, retriedLater };
  }

  /**
   * Handles chat_member updates on mandatory channels.
   */
  async handleChatMemberUpdate(
    chatId: string,
    userId: string,
    newStatus: string,
    isMember?: boolean,
  ): Promise<void> {
    const channel = await this.channelRepo.findOne({
      where: { chatId, isActive: true },
    });
    if (!channel) {
      return;
    }

    const contest = await this.contestRepo.findOne({
      where: { status: ContestStatus.ACTIVE },
    });
    if (!contest) {
      return;
    }

    const participant = await this.participantRepo.findOne({
      where: { contestId: contest.id, userId },
    });
    if (
      !participant ||
      !participant.captchaPassed ||
      participant.isBanned ||
      participant.wasMemberBefore ||
      !participant.referrerId
    ) {
      return;
    }

    const isNowMember = this.subscriptionService.isMemberStatus(
      newStatus,
      isMember,
    );

    if (!isNowMember) {
      const didCancel = await this.cancelOnLeave(contest.id, userId);
      if (didCancel) {
        this.logger.debug(
          `Cancelled referral for user=${userId} after leaving channel=${chatId}`,
        );
      }
      return;
    }

    // Re-joined: verify all active channels before restarting 24h timer
    try {
      const subCheck =
        await this.subscriptionService.checkUserSubscriptions(userId);
      if (subCheck.allSubscribed) {
        await this.activatePendingIfEligible(contest.id, userId);
      }
    } catch (err) {
      this.logger.warn(
        `Failed to verify all channels on chat_member rejoin for user=${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Alerts all admins if the bot is removed or demoted from a mandatory channel.
   */
  async handleBotChatMemberUpdate(
    chatId: string,
    chatTitle: string,
    newStatus: string,
  ): Promise<void> {
    if (newStatus === 'administrator' || newStatus === 'creator') {
      return;
    }

    const channel = await this.channelRepo.findOne({
      where: { chatId, isActive: true },
    });
    if (!channel) {
      return;
    }

    const title = chatTitle || channel.title;
    await this.notifyAdmins(UZ_TEXTS.alerts.botDemoted(title, chatId));
  }

  private async checkReferralSurge(
    contestId: number,
    referrerId: string,
  ): Promise<void> {
    const windowStart = new Date(
      Date.now() - this.surgeWindowMinutes * 60 * 1000,
    );

    const recentCount = await this.participantRepo
      .createQueryBuilder('p')
      .where('p.contest_id = :contestId', { contestId })
      .andWhere('p.referrer_id = :referrerId', { referrerId })
      .andWhere('p.status = :confirmed', {
        confirmed: ParticipantStatus.CONFIRMED,
      })
      .andWhere('p.was_member_before = false')
      .andWhere('p.is_banned = false')
      .andWhere('p.confirmed_at >= :windowStart', { windowStart })
      .getCount();

    if (recentCount < this.surgeThreshold) {
      return;
    }

    const alertKey = `surge:alert:${contestId}:${referrerId}`;
    const alertLockResult = await this.redis.set(
      alertKey,
      '1',
      'EX',
      this.surgeWindowMinutes * 60,
      'NX',
    );

    if (alertLockResult === 'OK') {
      await this.notifyAdmins(
        UZ_TEXTS.alerts.referralSurge(
          referrerId,
          recentCount,
          this.surgeWindowMinutes,
        ),
      );
    }
  }

  async notifyAdmins(message: string): Promise<void> {
    const adminIds = await this.rolesService.getAllAdminIds();
    for (const adminId of adminIds) {
      await this.bot.api
        .sendMessage(Number(adminId), message, { parse_mode: 'HTML' })
        .catch((err) => {
          this.logger.warn(
            `Failed to notify admin=${adminId}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
    }
  }
}
