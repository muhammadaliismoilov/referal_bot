import { Injectable, Logger } from '@nestjs/common';
import { InjectBot } from '@grammyjs/nestjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Bot } from 'grammy';
import { In, Repository } from 'typeorm';
import {
  AdminEntity,
  ChannelEntity,
  ContestEntity,
  ParticipantEntity,
  UserEntity,
} from '../../database/entities';
import { ContestStatus } from '../../database/enums/database.enums';
import { RedisService } from '../../redis/redis.service';
import { RolesService } from '../../auth/roles.service';
import { SubscriptionService } from '../subscription/subscription.service';
import { isValidTelegramUrl } from '../../common/utils/telegram.utils';

export interface AdminState {
  action:
    | 'contest_times'
    | 'contest_thresholds'
    | 'contest_channels'
    | 'contest_add_channel'
    | 'contest_prize_count'
    | 'contest_prize_input'
    | 'contest_prize_confirm'
    | 'contest_summary'
    | 'add_channel'
    | 'lookup_user'
    | 'add_admin'
    | 'remove_admin'
    | 'direct_message'
    | 'broadcast_message';
  data?: Record<string, unknown>;
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectBot() private readonly bot: Bot,
    @InjectRepository(ChannelEntity)
    private readonly channelRepo: Repository<ChannelEntity>,
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
    @InjectRepository(AdminEntity)
    private readonly adminRepo: Repository<AdminEntity>,
    private readonly rolesService: RolesService,
    private readonly subscriptionService: SubscriptionService,
    private readonly redis: RedisService,
  ) {}

  private stateKey(userId: string): string {
    return `admin:state:${userId}`;
  }

  async getState(userId: string): Promise<AdminState | null> {
    const raw = await this.redis.get(this.stateKey(userId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AdminState;
    } catch {
      this.logger.warn(`Corrupted admin state JSON for user=${userId}, clearing key`);
      await this.clearState(userId);
      return null;
    }
  }

  async setState(userId: string, state: AdminState): Promise<void> {
    await this.redis.set(
      this.stateKey(userId),
      JSON.stringify(state),
      'EX',
      1800,
    );
  }

  async clearState(userId: string): Promise<void> {
    await this.redis.del(this.stateKey(userId));
  }

  async hasActiveContest(): Promise<boolean> {
    const count = await this.contestRepo.count({
      where: { status: ContestStatus.ACTIVE },
    });
    return count > 0;
  }

  async listActiveChannels(): Promise<ChannelEntity[]> {
    return this.subscriptionService.getActiveChannels();
  }

  async addChannel(
    chatIdentifier: string,
    customInviteLink?: string,
  ): Promise<
    | { ok: true; channel: ChannelEntity }
    | { ok: false; reason: 'invalid_link' | 'not_admin' }
  > {
    const trimmedCustomLink = customInviteLink?.trim();
    if (trimmedCustomLink && !isValidTelegramUrl(trimmedCustomLink)) {
      return { ok: false, reason: 'invalid_link' };
    }

    try {
      const target = /^-?\d+$/.test(chatIdentifier)
        ? Number(chatIdentifier)
        : chatIdentifier;
      const chat = await this.bot.api.getChat(target);
      const botId = this.bot.botInfo?.id ?? (await this.bot.api.getMe()).id;
      const botMember = await this.bot.api.getChatMember(chat.id, botId);

      if (
        botMember.status !== 'administrator' &&
        botMember.status !== 'creator'
      ) {
        return { ok: false, reason: 'not_admin' };
      }

      const title = 'title' in chat && chat.title ? chat.title : chatIdentifier;
      let inviteLink = trimmedCustomLink;

      if (!inviteLink) {
        if ('username' in chat && chat.username) {
          inviteLink = `https://t.me/${chat.username}`;
        } else {
          inviteLink = await this.bot.api.exportChatInviteLink(chat.id);
        }
      }

      const chatIdStr = chat.id.toString();
      const existing = await this.channelRepo.findOne({
        where: { chatId: chatIdStr },
      });

      if (existing) {
        existing.title = title;
        existing.inviteLink = inviteLink;
        existing.isActive = true;
        const saved = await this.channelRepo.save(existing);
        return { ok: true, channel: saved };
      }

      const created = this.channelRepo.create({
        chatId: chatIdStr,
        title,
        inviteLink,
        isActive: true,
      });
      const saved = await this.channelRepo.save(created);
      return { ok: true, channel: saved };
    } catch (err) {
      this.logger.warn(
        `Failed to add channel=${chatIdentifier}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return { ok: false, reason: 'not_admin' };
    }
  }

  async removeChannel(channelId: number): Promise<void> {
    await this.channelRepo.update({ id: channelId }, { isActive: false });
  }

  async lookupUser(query: string): Promise<UserEntity | null> {
    const cleaned = query.trim();
    if (/^\d+$/.test(cleaned)) {
      return this.userRepo.findOne({ where: { id: cleaned } });
    }
    const username = cleaned.replace(/^@/, '');
    return this.userRepo
      .createQueryBuilder('u')
      .where('LOWER(u.username) = LOWER(:username)', { username })
      .getOne();
  }

  async setUserBan(
    contestId: number,
    userId: string,
    isBanned: boolean,
  ): Promise<void> {
    await this.participantRepo.update(
      { contestId, userId },
      { isBanned },
    );
  }

  async listAdmins(): Promise<{
    superAdmins: Array<{ id: string; username: string | null }>;
    dbAdmins: Array<{ userId: string; username: string | null }>;
  }> {
    const all = await this.rolesService.getAllAdminIds();
    const dbAdminRows = await this.adminRepo.find({ order: { createdAt: 'ASC' } });
    const users = all.length
      ? await this.userRepo.find({
          where: { id: In(all) },
          select: ['id', 'username'],
        })
      : [];
    const usernameMap = new Map(users.map((u) => [u.id, u.username]));

    const superAdmins = all
      .filter((id) => this.rolesService.isSuperAdmin(id))
      .map((id) => ({ id, username: usernameMap.get(id) ?? null }));

    const dbAdmins = dbAdminRows.map((a) => ({
      userId: a.userId,
      username: usernameMap.get(a.userId) ?? null,
    }));

    return { superAdmins, dbAdmins };
  }

  async addAdmin(userId: string, addedBy: string): Promise<void> {
    await this.adminRepo.upsert({ userId, addedBy }, ['userId']);
  }

  async removeAdmin(
    userId: string,
  ): Promise<'super_admin' | 'removed' | 'not_found'> {
    if (this.rolesService.isSuperAdmin(userId)) {
      return 'super_admin';
    }
    const res = await this.adminRepo.delete({ userId });
    return (res.affected ?? 0) > 0 ? 'removed' : 'not_found';
  }
}
