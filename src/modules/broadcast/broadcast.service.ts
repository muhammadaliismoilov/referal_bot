import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import {
  BroadcastEntity,
  BroadcastRecipientEntity,
  UserEntity,
} from '../../database/entities';
import {
  BroadcastRecipientStatus,
  BroadcastStatus,
} from '../../database/enums/database.enums';
import { BROADCAST_QUEUE, BroadcastJobData } from './broadcast.constants';

@Injectable()
export class BroadcastService implements OnModuleInit {
  private readonly logger = new Logger(BroadcastService.name);

  constructor(
    @InjectQueue(BROADCAST_QUEUE)
    private readonly broadcastQueue: Queue<BroadcastJobData>,
    @InjectRepository(BroadcastEntity)
    private readonly broadcastRepo: Repository<BroadcastEntity>,
    @InjectRepository(BroadcastRecipientEntity)
    private readonly recipientRepo: Repository<BroadcastRecipientEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /**
   * On restart, resume any 'processing' broadcasts by re-enqueueing ONLY 'pending' recipients.
   * Deterministic jobId prevents duplicate delivery.
   */
  async onModuleInit(): Promise<void> {
    const activeBroadcasts = await this.broadcastRepo.find({
      where: { status: BroadcastStatus.PROCESSING },
    });

    for (const broadcast of activeBroadcasts) {
      const pendingRecipients = await this.recipientRepo.find({
        where: {
          broadcastId: broadcast.id,
          status: BroadcastRecipientStatus.PENDING,
        },
        select: ['userId'],
      });

      if (pendingRecipients.length === 0) {
        this.logger.warn(
          `Broadcast #${broadcast.id} has 0 pending recipients while processing; finalizing as completed`,
        );
        await this.broadcastRepo.update(
          { id: broadcast.id, status: BroadcastStatus.PROCESSING },
          { status: BroadcastStatus.COMPLETED },
        );
        continue;
      }

      this.logger.log(
        `Resuming broadcast #${broadcast.id} with ${pendingRecipients.length} pending recipients`,
      );

      await this.enqueueRecipients(
        broadcast.id,
        broadcast.fromChatId,
        Number(broadcast.messageId),
        pendingRecipients.map((r) => r.userId),
      );
    }
  }

  async countEligibleUsers(): Promise<number> {
    return this.userRepo.count({ where: { isBlocked: false } });
  }

  async createDraftBroadcast(
    adminId: string,
    fromChatId: string,
    messageId: number,
  ): Promise<BroadcastEntity> {
    const broadcast = this.broadcastRepo.create({
      adminId,
      fromChatId,
      messageId: String(messageId),
      status: BroadcastStatus.DRAFT,
    });
    return this.broadcastRepo.save(broadcast);
  }

  async cancelBroadcast(broadcastId: number): Promise<boolean> {
    const res = await this.broadcastRepo.update(
      { id: broadcastId, status: BroadcastStatus.DRAFT },
      { status: BroadcastStatus.CANCELLED },
    );
    return (res.affected ?? 0) > 0;
  }

  async startBroadcast(
    broadcastId: number,
  ): Promise<{ started: boolean; recipientCount: number }> {
    const lockRes = await this.broadcastRepo
      .createQueryBuilder()
      .update(BroadcastEntity)
      .set({ status: BroadcastStatus.PROCESSING })
      .where('id = :id AND status = :draft', {
        id: broadcastId,
        draft: BroadcastStatus.DRAFT,
      })
      .execute();

    if ((lockRes.affected ?? 0) === 0) {
      return { started: false, recipientCount: 0 };
    }

    const broadcast = await this.broadcastRepo.findOneByOrFail({
      id: broadcastId,
    });

    const users = await this.userRepo.find({
      where: { isBlocked: false },
      select: ['id'],
    });

    if (users.length === 0) {
      await this.broadcastRepo.update(
        { id: broadcastId },
        { status: BroadcastStatus.COMPLETED },
      );
      return { started: true, recipientCount: 0 };
    }

    // Bulk insert recipients with status = 'pending'
    const recipientRows = users.map((u) => ({
      broadcastId,
      userId: u.id,
      status: BroadcastRecipientStatus.PENDING,
    }));

    const chunkSize = 1000;
    for (let i = 0; i < recipientRows.length; i += chunkSize) {
      await this.recipientRepo
        .createQueryBuilder()
        .insert()
        .into(BroadcastRecipientEntity)
        .values(recipientRows.slice(i, i + chunkSize))
        .orIgnore()
        .execute();
    }

    await this.enqueueRecipients(
      broadcastId,
      broadcast.fromChatId,
      Number(broadcast.messageId),
      users.map((u) => u.id),
    );

    return { started: true, recipientCount: users.length };
  }

  private async enqueueRecipients(
    broadcastId: number,
    fromChatId: string,
    messageId: number,
    userIds: string[],
  ): Promise<void> {
    const jobs = userIds.map((userId) => ({
      name: 'send',
      data: {
        broadcastId,
        userId,
        fromChatId,
        messageId,
      },
      opts: {
        jobId: `broadcast_${broadcastId}_${userId}`,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    }));

    const chunkSize = 1000;
    for (let i = 0; i < jobs.length; i += chunkSize) {
      await this.broadcastQueue.addBulk(jobs.slice(i, i + chunkSize));
    }
  }
}
