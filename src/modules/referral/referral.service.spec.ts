import { ConfigService } from '@nestjs/config';
import { Bot } from 'grammy';
import { Repository } from 'typeorm';
import { ReferralService } from './referral.service';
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

describe('ReferralService (24-hour rule)', () => {
  let service: ReferralService;
  let participantRepo: jest.Mocked<Repository<ParticipantEntity>>;
  let contestRepo: jest.Mocked<Repository<ContestEntity>>;
  let channelRepo: jest.Mocked<Repository<ChannelEntity>>;
  let subscriptionService: jest.Mocked<SubscriptionService>;
  let qbMock: {
    update: jest.Mock;
    set: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    execute: jest.Mock;
    getMany: jest.Mock;
    getCount: jest.Mock;
  };

  beforeEach(() => {
    qbMock = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
      getMany: jest.fn().mockResolvedValue([]),
      getCount: jest.fn().mockResolvedValue(0),
    };

    participantRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(qbMock),
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<ParticipantEntity>>;

    contestRepo = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<ContestEntity>>;

    channelRepo = {
      findOne: jest.fn(),
    } as unknown as jest.Mocked<Repository<ChannelEntity>>;

    subscriptionService = {
      checkUserSubscriptions: jest.fn(),
      isMemberStatus: jest.fn(),
    } as unknown as jest.Mocked<SubscriptionService>;

    const botMock = { api: { sendMessage: jest.fn().mockResolvedValue({}) } } as unknown as Bot;
    const rolesMock = { getAllAdminIds: jest.fn().mockResolvedValue([]) } as unknown as RolesService;
    const redisMock = { set: jest.fn().mockResolvedValue('OK') } as unknown as RedisService;
    const configMock = {
      get: jest.fn((_k: string, def: number) => def),
    } as unknown as ConfigService;

    service = new ReferralService(
      botMock,
      participantRepo,
      contestRepo,
      channelRepo,
      subscriptionService,
      rolesMock,
      redisMock,
      configMock,
    );
  });

  it('should set status=pending and confirm_after = now + 24h when activating eligible referral', async () => {
    const now = new Date('2026-12-21T10:00:00.000Z');
    const ok = await service.activatePendingIfEligible(1, '200', now);

    expect(ok).toBe(true);
    expect(qbMock.set).toHaveBeenCalledWith({
      status: ParticipantStatus.PENDING,
      confirmAfter: new Date('2026-12-22T10:00:00.000Z'),
      confirmedAt: null,
    });
  });

  it('should confirm due pending referrals when user is still subscribed', async () => {
    const contest: ContestEntity = {
      id: 1,
      status: ContestStatus.ACTIVE,
      startsAt: new Date('2026-12-20T00:00:00Z'),
      endsAt: new Date('2026-12-30T00:00:00Z'),
      minForMoney: 0,
      minForBook: 0,
      prizes: [],
    };
    contestRepo.findOne.mockResolvedValue(contest);
    qbMock.getMany.mockResolvedValue([
      { contestId: 1, userId: '201', referrerId: '100', status: ParticipantStatus.PENDING },
    ]);
    subscriptionService.checkUserSubscriptions.mockResolvedValue({
      total: 2,
      subscribedCount: 2,
      missingChannels: [],
      allSubscribed: true,
    });

    const result = await service.processDuePendingReferrals();
    expect(result).toEqual({ confirmed: 1, cancelled: 0, retriedLater: 0 });
    expect(qbMock.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: ParticipantStatus.CONFIRMED }),
    );
  });

  it('should cancel due pending referral when user left a channel', async () => {
    const contest: ContestEntity = {
      id: 1,
      status: ContestStatus.ACTIVE,
      startsAt: new Date('2026-12-20T00:00:00Z'),
      endsAt: new Date('2026-12-30T00:00:00Z'),
      minForMoney: 0,
      minForBook: 0,
      prizes: [],
    };
    contestRepo.findOne.mockResolvedValue(contest);
    qbMock.getMany.mockResolvedValue([
      { contestId: 1, userId: '202', referrerId: '100', status: ParticipantStatus.PENDING },
    ]);
    subscriptionService.checkUserSubscriptions.mockResolvedValue({
      total: 2,
      subscribedCount: 1,
      missingChannels: [],
      allSubscribed: false,
    });

    const result = await service.processDuePendingReferrals();
    expect(result).toEqual({ confirmed: 0, cancelled: 1, retriedLater: 0 });
    expect(qbMock.set).toHaveBeenCalledWith({
      status: ParticipantStatus.CANCELLED,
      confirmAfter: null,
    });
  });

  it('should NOT change status when Telegram API throws an error (retry later)', async () => {
    const contest: ContestEntity = {
      id: 1,
      status: ContestStatus.ACTIVE,
      startsAt: new Date('2026-12-20T00:00:00Z'),
      endsAt: new Date('2026-12-30T00:00:00Z'),
      minForMoney: 0,
      minForBook: 0,
      prizes: [],
    };
    contestRepo.findOne.mockResolvedValue(contest);
    qbMock.getMany.mockResolvedValue([
      { contestId: 1, userId: '203', referrerId: '100', status: ParticipantStatus.PENDING },
    ]);
    subscriptionService.checkUserSubscriptions.mockRejectedValue(
      new Error('Telegram network error'),
    );

    const result = await service.processDuePendingReferrals();
    expect(result).toEqual({ confirmed: 0, cancelled: 0, retriedLater: 1 });
    expect(qbMock.update).not.toHaveBeenCalled();
  });

  it('should cancel on leave and restart 24h pending on rejoin via chat_member', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 1,
      chatId: '-1001',
      title: 'Test',
      inviteLink: 'https://t.me/test',
      isActive: true,
    });
    contestRepo.findOne.mockResolvedValue({
      id: 1,
      status: ContestStatus.ACTIVE,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 86400000),
      minForMoney: 0,
      minForBook: 0,
      prizes: [],
    });
    participantRepo.findOne.mockResolvedValue({
      contestId: 1,
      userId: '204',
      referrerId: '100',
      captchaPassed: true,
      wasMemberBefore: false,
      isBanned: false,
      status: ParticipantStatus.PENDING,
    } as ParticipantEntity);

    // Leave
    subscriptionService.isMemberStatus.mockReturnValueOnce(false);
    await service.handleChatMemberUpdate('-1001', '204', 'left');
    expect(qbMock.set).toHaveBeenCalledWith({
      status: ParticipantStatus.CANCELLED,
      confirmAfter: null,
    });

    // Rejoin
    subscriptionService.isMemberStatus.mockReturnValueOnce(true);
    subscriptionService.checkUserSubscriptions.mockResolvedValueOnce({
      total: 1,
      subscribedCount: 1,
      missingChannels: [],
      allSubscribed: true,
    });
    await service.handleChatMemberUpdate('-1001', '204', 'member');
    expect(qbMock.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: ParticipantStatus.PENDING }),
    );
  });
});
