import { Injectable, Logger } from '@nestjs/common';
import { InjectBot } from '@grammyjs/nestjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Bot, GrammyError } from 'grammy';
import { Repository } from 'typeorm';
import { ChannelEntity } from '../../database/entities';

export interface SubscriptionCheckResult {
  total: number;
  subscribedCount: number;
  missingChannels: ChannelEntity[];
  allSubscribed: boolean;
}

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    @InjectBot() private readonly bot: Bot,
    @InjectRepository(ChannelEntity)
    private readonly channelRepo: Repository<ChannelEntity>,
  ) {}

  isMemberStatus(status: string, isMember?: boolean): boolean {
    if (
      status === 'creator' ||
      status === 'administrator' ||
      status === 'member'
    ) {
      return true;
    }
    return status === 'restricted' && isMember === true;
  }

  async getActiveChannels(): Promise<ChannelEntity[]> {
    return this.channelRepo.find({
      where: { isActive: true },
      order: { id: 'ASC' },
    });
  }

  async checkChannelMembership(chatId: string, userId: string): Promise<boolean> {
    try {
      const member = await this.bot.api.getChatMember(
        Number(chatId),
        Number(userId),
      );
      const isMember =
        'is_member' in member ? Boolean(member.is_member) : undefined;
      return this.isMemberStatus(member.status, isMember);
    } catch (err) {
      if (err instanceof GrammyError) {
        const desc = err.description.toLowerCase();
        if (
          err.error_code === 400 &&
          (desc.includes('user not found') ||
            desc.includes('participant_id_invalid') ||
            desc.includes('user_not_participant'))
        ) {
          return false;
        }
      }
      this.logger.warn(
        `Telegram getChatMember failed for chat=${chatId}, user=${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw err;
    }
  }

  async checkUserSubscriptions(userId: string): Promise<SubscriptionCheckResult> {
    const channels = await this.getActiveChannels();
    if (channels.length === 0) {
      return {
        total: 0,
        subscribedCount: 0,
        missingChannels: [],
        allSubscribed: true,
      };
    }

    const missingChannels: ChannelEntity[] = [];
    let subscribedCount = 0;

    for (const channel of channels) {
      const isSubscribed = await this.checkChannelMembership(
        channel.chatId,
        userId,
      );
      if (isSubscribed) {
        subscribedCount++;
      } else {
        missingChannels.push(channel);
      }
    }

    return {
      total: channels.length,
      subscribedCount,
      missingChannels,
      allSubscribed: missingChannels.length === 0,
    };
  }
}
