import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ContestService } from './contest.service';
import { ReferralService } from '../referral/referral.service';
import { UZ_TEXTS } from '../../common/texts/uz';

@Injectable()
export class ContestCron {
  private readonly logger = new Logger(ContestCron.name);
  private isRunning = false;

  constructor(
    private readonly contestService: ContestService,
    private readonly referralService: ReferralService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async checkContestEnd(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      const stuckChecking = await this.contestService.getCheckingContest();
      if (stuckChecking) {
        const resumed = await this.contestService.resumeCheckingContest(
          stuckChecking.id,
        );
        if (resumed.started) {
          await this.referralService.notifyAdmins(
            UZ_TEXTS.admin.contestFinishedSummary(
              stuckChecking.id,
              resumed.confirmedPending,
              resumed.cancelledConfirmed,
            ),
          );
        }
        return;
      }

      const active = await this.contestService.getActiveContest();
      if (!active) return;

      if (active.endsAt.getTime() <= Date.now()) {
        this.logger.log(`Contest #${active.id} reached ends_at, starting checking...`);
        const result = await this.contestService.finishContest(active.id);
        if (result.started) {
          await this.referralService.notifyAdmins(
            UZ_TEXTS.admin.contestFinishedSummary(
              active.id,
              result.confirmedPending,
              result.cancelledConfirmed,
            ),
          );
        }
      }
    } catch (err) {
      this.logger.error(
        'Error in ContestCron',
        err instanceof Error ? err.stack : String(err),
      );
    } finally {
      this.isRunning = false;
    }
  }
}
