import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BotUpdate } from './bot.update';
import { AdminUpdate } from './admin.update';
import { CaptchaService } from '../modules/captcha/captcha.service';
import { SubscriptionService } from '../modules/subscription/subscription.service';
import { ParticipantService } from '../modules/participant/participant.service';
import { ReferralService } from '../modules/referral/referral.service';
import { ReferralCron } from '../modules/referral/referral.cron';
import { RatingService } from '../modules/rating/rating.service';
import { ContestService } from '../modules/contest/contest.service';
import { ContestCron } from '../modules/contest/contest.cron';
import { AdminService } from '../modules/admin/admin.service';
import { BroadcastService } from '../modules/broadcast/broadcast.service';
import { BroadcastProcessor } from '../modules/broadcast/broadcast.processor';
import { BROADCAST_QUEUE } from '../modules/broadcast/broadcast.constants';

@Module({
  imports: [
    BullModule.registerQueue({
      name: BROADCAST_QUEUE,
    }),
  ],
  providers: [
    BotUpdate,
    AdminUpdate,
    CaptchaService,
    SubscriptionService,
    ParticipantService,
    ReferralService,
    ReferralCron,
    RatingService,
    ContestService,
    ContestCron,
    AdminService,
    BroadcastService,
    BroadcastProcessor,
  ],
  exports: [
    CaptchaService,
    SubscriptionService,
    ParticipantService,
    ReferralService,
    RatingService,
    ContestService,
    AdminService,
    BroadcastService,
  ],
})
export class BotModule {}
