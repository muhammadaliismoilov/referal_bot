import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ReferralService } from './referral.service';

@Injectable()
export class ReferralCron {
  private readonly logger = new Logger(ReferralCron.name);
  private isRunning = false;

  constructor(private readonly referralService: ReferralService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handlePendingReferrals(): Promise<void> {
    if (this.isRunning) {
      return;
    }
    this.isRunning = true;
    try {
      const result = await this.referralService.processDuePendingReferrals();
      if (
        result.confirmed > 0 ||
        result.cancelled > 0 ||
        result.retriedLater > 0
      ) {
        this.logger.log(
          `24h referral cron: confirmed=${result.confirmed}, cancelled=${result.cancelled}, retriedLater=${result.retriedLater}`,
        );
      }
    } catch (err) {
      this.logger.error(
        'Error in 24h referral cron',
        err instanceof Error ? err.stack : String(err),
      );
    } finally {
      this.isRunning = false;
    }
  }
}
