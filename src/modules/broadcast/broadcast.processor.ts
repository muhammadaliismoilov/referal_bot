import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectBot } from '@grammyjs/nestjs';
import { InjectRepository } from '@nestjs/typeorm';
import { DelayedError, Job } from 'bullmq';
import { Bot, GrammyError } from 'grammy';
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
import { UZ_TEXTS } from '../../common/texts/uz';
import { isPermanentDeliveryError } from '../../common/utils/telegram.utils';

@Processor(BROADCAST_QUEUE, {
  limiter: {
    max: 25,
    duration: 1000,
  },
  concurrency: 5,
})
export class BroadcastProcessor extends WorkerHost {
  private readonly logger = new Logger(BroadcastProcessor.name);

  constructor(
    @InjectBot() private readonly bot: Bot,
    @InjectRepository(BroadcastEntity)
    private readonly broadcastRepo: Repository<BroadcastEntity>,
    @InjectRepository(BroadcastRecipientEntity)
    private readonly recipientRepo: Repository<BroadcastRecipientEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {
    super();
  }

  async process(
    job: Job<BroadcastJobData>,
    token?: string,
  ): Promise<void> {
    const { broadcastId, userId, fromChatId, messageId } = job.data;

    // Idempotency check: never re-send if not pending
    const recipient = await this.recipientRepo.findOne({
      where: { broadcastId, userId },
    });
    if (!recipient || recipient.status !== BroadcastRecipientStatus.PENDING) {
      return;
    }

    try {
      await this.bot.api.copyMessage(
        Number(userId),
        Number(fromChatId),
        messageId,
      );

      await this.recipientRepo.update(
        { broadcastId, userId, status: BroadcastRecipientStatus.PENDING },
        { status: BroadcastRecipientStatus.SENT },
      );
    } catch (err) {
      if (err instanceof GrammyError) {
        if (err.error_code === 429) {
          const retryAfter = err.parameters?.retry_after ?? 1;
          this.logger.warn(
            `Rate limited (429) on broadcast #${broadcastId}, delaying ${retryAfter}s`,
          );
          await job.moveToDelayed(Date.now() + retryAfter * 1000, token);
          throw new DelayedError();
        }

        if (isPermanentDeliveryError(err)) {
          await this.userRepo.update({ id: userId }, { isBlocked: true });
          await this.recipientRepo.update(
            { broadcastId, userId, status: BroadcastRecipientStatus.PENDING },
            { status: BroadcastRecipientStatus.BLOCKED },
          );
          await this.checkAndFinalizeBroadcast(broadcastId);
          return;
        }
      }

      this.logger.debug(
        `Broadcast #${broadcastId} failed for user=${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      await this.recipientRepo.update(
        { broadcastId, userId, status: BroadcastRecipientStatus.PENDING },
        { status: BroadcastRecipientStatus.FAILED },
      );
    }

    await this.checkAndFinalizeBroadcast(broadcastId);
  }

  private async checkAndFinalizeBroadcast(broadcastId: number): Promise<void> {
    const stillPending = await this.recipientRepo.findOne({
      where: { broadcastId, status: BroadcastRecipientStatus.PENDING },
      select: ['userId'],
    });

    if (stillPending) {
      return;
    }

    const completeRes = await this.broadcastRepo
      .createQueryBuilder()
      .update(BroadcastEntity)
      .set({ status: BroadcastStatus.COMPLETED })
      .where('id = :id AND status = :processing', {
        id: broadcastId,
        processing: BroadcastStatus.PROCESSING,
      })
      .execute();

    if ((completeRes.affected ?? 0) === 0) {
      return;
    }

    const broadcast = await this.broadcastRepo.findOne({
      where: { id: broadcastId },
    });
    if (!broadcast) return;

    const [sent, blocked, failed] = await Promise.all([
      this.recipientRepo.count({
        where: { broadcastId, status: BroadcastRecipientStatus.SENT },
      }),
      this.recipientRepo.count({
        where: { broadcastId, status: BroadcastRecipientStatus.BLOCKED },
      }),
      this.recipientRepo.count({
        where: { broadcastId, status: BroadcastRecipientStatus.FAILED },
      }),
    ]);

    await this.bot.api
      .sendMessage(
        Number(broadcast.adminId),
        UZ_TEXTS.admin.broadcastReport(broadcastId, sent, blocked, failed),
        { parse_mode: 'HTML' },
      )
      .catch((err) => {
        this.logger.warn(
          `Failed to send broadcast #${broadcastId} report to admin=${broadcast.adminId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
  }
}
