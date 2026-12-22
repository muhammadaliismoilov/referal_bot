import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ParticipantEntity, UserEntity } from '../../database/entities';
import { ParticipantStatus } from '../../database/enums/database.enums';

export interface TelegramUserInfo {
  id: string;
  username: string | null;
  fullName: string;
}

@Injectable()
export class ParticipantService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
  ) {}

  async upsertUser(info: TelegramUserInfo): Promise<UserEntity> {
    await this.userRepo.upsert(
      {
        id: info.id,
        username: info.username,
        fullName: info.fullName,
        isBlocked: false,
      },
      ['id'],
    );
    return this.userRepo.findOneByOrFail({ id: info.id });
  }

  async markUserBlocked(userId: string): Promise<void> {
    await this.userRepo.update({ id: userId }, { isBlocked: true });
  }

  async findParticipant(
    contestId: number,
    userId: string,
  ): Promise<ParticipantEntity | null> {
    return this.participantRepo.findOne({
      where: { contestId, userId },
    });
  }

  async getOrCreateParticipant(
    contestId: number,
    userId: string,
    rawReferrerId: string | null,
    wasMemberBefore: boolean,
  ): Promise<{ participant: ParticipantEntity; isNew: boolean }> {
    const existing = await this.findParticipant(contestId, userId);
    if (existing) {
      return { participant: existing, isNew: false };
    }

    let validReferrerId: string | null = null;
    if (rawReferrerId && rawReferrerId !== userId && /^\d+$/.test(rawReferrerId)) {
      const refUser = await this.userRepo.findOne({
        where: { id: rawReferrerId },
        select: ['id'],
      });
      if (refUser) {
        validReferrerId = rawReferrerId;
      }
    }

    const insertResult = await this.participantRepo
      .createQueryBuilder()
      .insert()
      .into(ParticipantEntity)
      .values({
        contestId,
        userId,
        referrerId: validReferrerId,
        status: ParticipantStatus.NEW,
        captchaPassed: false,
        wasMemberBefore,
        isBanned: false,
      })
      .orIgnore()
      .returning('user_id')
      .execute();

    const isNew =
      Array.isArray(insertResult.raw) && insertResult.raw.length > 0;

    const created = await this.participantRepo.findOneByOrFail({
      contestId,
      userId,
    });
    return { participant: created, isNew };
  }

  async markCaptchaPassed(contestId: number, userId: string): Promise<void> {
    await this.participantRepo
      .createQueryBuilder()
      .update(ParticipantEntity)
      .set({ captchaPassed: true })
      .where('contest_id = :contestId AND user_id = :userId AND captcha_passed = false', {
        contestId,
        userId,
      })
      .execute();
  }
}
