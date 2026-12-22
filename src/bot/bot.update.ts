import { Injectable, UseGuards } from '@nestjs/common';
import { CallbackQuery, Ctx, Hears, On, Start, Update } from '@grammyjs/nestjs';
import { Context } from 'grammy';
import { UZ_TEXTS } from '../common/texts/uz';
import {
  escapeHtml,
  safeEditMessageText,
} from '../common/utils/telegram.utils';
import { GrammyRolesGuard } from '../auth/grammy-roles.guard';
import { CaptchaGuard } from '../auth/captcha.guard';
import { RequireCaptcha } from '../auth/roles.decorator';
import { RolesService } from '../auth/roles.service';
import { CaptchaService } from '../modules/captcha/captcha.service';
import { SubscriptionService } from '../modules/subscription/subscription.service';
import { ParticipantService } from '../modules/participant/participant.service';
import { ReferralService } from '../modules/referral/referral.service';
import { RatingService } from '../modules/rating/rating.service';
import { ContestService } from '../modules/contest/contest.service';
import { AdminService } from '../modules/admin/admin.service';
import { ContestStatus } from '../database/enums/database.enums';
import {
  buildCaptchaKeyboard,
  buildMainMenuKeyboard,
  buildSubscriptionKeyboard,
} from './keyboards/bot.keyboards';

@Update()
@UseGuards(GrammyRolesGuard)
@Injectable()
export class BotUpdate {
  constructor(
    private readonly rolesService: RolesService,
    private readonly captchaService: CaptchaService,
    private readonly subscriptionService: SubscriptionService,
    private readonly participantService: ParticipantService,
    private readonly referralService: ReferralService,
    private readonly ratingService: RatingService,
    private readonly contestService: ContestService,
    private readonly adminService: AdminService,
  ) {}

  @Start()
  async onStart(@Ctx() ctx: Context): Promise<void> {
    if (ctx.chat?.type !== 'private' || !ctx.from) {
      return;
    }

    const userId = ctx.from.id.toString();
    const fullName = [ctx.from.first_name, ctx.from.last_name]
      .filter(Boolean)
      .join(' ')
      .trim() || 'Foydalanuvchi';

    await this.participantService.upsertUser({
      id: userId,
      username: ctx.from.username ?? null,
      fullName,
    });

    const isAdmin = await this.rolesService.isAdmin(userId);
    if (isAdmin) {
      await this.adminService.clearState(userId);
    }

    const activeContest = await this.contestService.getActiveContest();

    if (!activeContest) {
      const latest = await this.contestService.getLatestContest();
      let msg: string = UZ_TEXTS.common.noActiveContest;
      if (latest?.status === ContestStatus.CHECKING) {
        msg = UZ_TEXTS.common.contestChecking;
      } else if (latest?.status === ContestStatus.FINISHED) {
        msg = UZ_TEXTS.common.contestFinished;
      }

      if (isAdmin) {
        await ctx.reply(msg, {
          reply_markup: buildMainMenuKeyboard(true),
        });
      } else {
        await ctx.reply(msg);
      }
      return;
    }

    // Parse referral payload: /start r123456
    const rawPayload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    const refMatch = /^r(\d+)$/.exec(rawPayload);
    const rawReferrerId = refMatch ? refMatch[1] : null;

    // Check if first entry for this contest
    let participant = await this.participantService.findParticipant(
      activeContest.id,
      userId,
    );

    if (!participant) {
      let wasMemberBefore = false;
      try {
        const subCheck =
          await this.subscriptionService.checkUserSubscriptions(userId);
        if (subCheck.total > 0 && subCheck.allSubscribed) {
          wasMemberBefore = true;
        }
      } catch {
        // Avoid falsely crediting pre-existing channel members during a transient API error
        await ctx.reply(UZ_TEXTS.common.errorGeneric);
        return;
      }

      const created = await this.participantService.getOrCreateParticipant(
        activeContest.id,
        userId,
        rawReferrerId,
        wasMemberBefore,
      );
      participant = created.participant;
    }

    if (participant.isBanned) {
      await ctx.reply(UZ_TEXTS.common.bannedUser);
      return;
    }

    if (!participant.captchaPassed) {
      await this.sendCaptcha(ctx, userId);
      return;
    }

    await this.handleSubscriptionFlow(ctx, userId, isAdmin);
  }

  @CallbackQuery(/^cap:(\d+)$/)
  async onCaptchaAnswer(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from || !ctx.callbackQuery?.data) {
      return;
    }

    const userId = ctx.from.id.toString();
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^cap:(\d+)$/.exec(ctx.callbackQuery.data);
    if (!match) {
      return;
    }

    const selected = Number(match[1]);
    const result = await this.captchaService.verifyAnswer(userId, selected);

    if (result.status === 'blocked') {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.captcha.blocked(result.remainingMinutes),
        show_alert: true,
      });
      await ctx.editMessageText(
        UZ_TEXTS.captcha.blocked(result.remainingMinutes),
      ).catch(() => undefined);
      return;
    }

    if (result.status === 'expired') {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.captcha.expired,
        show_alert: false,
      });
      await ctx.deleteMessage().catch(() => undefined);
      await this.sendCaptcha(ctx, userId);
      return;
    }

    if (result.status === 'wrong') {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.captcha.wrongAttempt(result.attemptsLeft),
        show_alert: true,
      });
      await ctx.deleteMessage().catch(() => undefined);
      await this.sendCaptcha(ctx, userId);
      return;
    }

    // Passed
    await ctx.answerCallbackQuery({ text: UZ_TEXTS.captcha.passed });
    await ctx.deleteMessage().catch(() => undefined);

    const activeContest = await this.contestService.getActiveContest();
    if (!activeContest) {
      await ctx.reply(UZ_TEXTS.common.noActiveContest);
      return;
    }

    await this.participantService.markCaptchaPassed(activeContest.id, userId);
    const isAdmin = await this.rolesService.isAdmin(userId);
    await this.handleSubscriptionFlow(ctx, userId, isAdmin);
  }

  @CallbackQuery('check_sub')
  @UseGuards(CaptchaGuard)
  @RequireCaptcha()
  async onCheckSubscription(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) {
      return;
    }

    const userId = ctx.from.id.toString();
    const isAdmin = await this.rolesService.isAdmin(userId);
    const subCheck =
      await this.subscriptionService.checkUserSubscriptions(userId);

    if (subCheck.allSubscribed) {
      const activeContest = await this.contestService.getActiveContest();
      if (activeContest) {
        await this.referralService.activatePendingIfEligible(
          activeContest.id,
          userId,
        );
      }

      await ctx.answerCallbackQuery({ text: UZ_TEXTS.subscription.success });
      await ctx.deleteMessage().catch(() => undefined);
      await ctx.reply(UZ_TEXTS.subscription.success, {
        reply_markup: buildMainMenuKeyboard(isAdmin),
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: UZ_TEXTS.subscription.mustSubscribeFirst,
      show_alert: true,
    });

    const text = UZ_TEXTS.subscription.partial(
      subCheck.total,
      subCheck.subscribedCount,
      subCheck.missingChannels.length,
    );
    const keyboard = buildSubscriptionKeyboard(subCheck.missingChannels);

    await safeEditMessageText(ctx, text, { reply_markup: keyboard }).catch(
      async () => {
        await ctx.reply(text, { reply_markup: keyboard });
      },
    );
  }

  @Hears(UZ_TEXTS.menu.myResult)
  @UseGuards(CaptchaGuard)
  @RequireCaptcha()
  async onMyResult(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const contest = await this.contestService.getActiveContest();
    if (!contest) {
      await ctx.reply(UZ_TEXTS.common.noActiveContest);
      return;
    }

    const stats = await this.ratingService.getUserStats(
      contest.id,
      ctx.from.id.toString(),
    );
    await ctx.reply(
      UZ_TEXTS.referral.myResultMessage(
        stats.confirmed,
        stats.pending,
        stats.cancelled,
        contest.minForMoney,
        contest.minForBook,
      ),
      { parse_mode: 'HTML' },
    );
  }

  @Hears(UZ_TEXTS.menu.myLink)
  @UseGuards(CaptchaGuard)
  @RequireCaptcha()
  async onMyLink(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const contest = await this.contestService.getActiveContest();
    if (!contest) {
      await ctx.reply(UZ_TEXTS.common.noActiveContest);
      return;
    }

    const userId = ctx.from.id.toString();
    const stats = await this.ratingService.getUserStats(contest.id, userId);
    const link = `https://t.me/${ctx.me.username}?start=r${userId}`;

    await ctx.reply(UZ_TEXTS.referral.myLinkMessage(link, stats.confirmed), {
      parse_mode: 'HTML',
    });
  }

  @Hears(UZ_TEXTS.menu.rating)
  @UseGuards(CaptchaGuard)
  @RequireCaptcha()
  async onRating(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const contest = await this.contestService.getActiveContest();
    if (!contest) {
      await ctx.reply(UZ_TEXTS.common.noActiveContest);
      return;
    }

    const userId = ctx.from.id.toString();
    const { top30, myRank } = await this.ratingService.getContestRating(
      contest.id,
      userId,
    );

    if (top30.length === 0) {
      await ctx.reply(UZ_TEXTS.rating.empty);
      return;
    }

    let text = UZ_TEXTS.rating.title;
    for (const row of top30) {
      text += UZ_TEXTS.rating.row(row.rank, escapeHtml(row.maskedName), row.score);
    }

    if (myRank) {
      text += UZ_TEXTS.rating.myRank(myRank.rank, myRank.score);
    } else {
      text += UZ_TEXTS.rating.notInRating;
    }

    await ctx.reply(text, { parse_mode: 'HTML' });
  }

  @Hears(UZ_TEXTS.menu.rules)
  @UseGuards(CaptchaGuard)
  @RequireCaptcha()
  async onRules(@Ctx() ctx: Context): Promise<void> {
    const active = await this.contestService.getActiveContest();
    let text: string = UZ_TEXTS.referral.rulesMessage;
    if (active?.prizes && active.prizes.length > 0) {
      text += UZ_TEXTS.admin.rulesPrizesSection(active.prizes);
    }
    await ctx.reply(text, { parse_mode: 'HTML' });
  }

  @On('chat_member')
  async onChatMember(@Ctx() ctx: Context): Promise<void> {
    const update = ctx.chatMember;
    if (!update) {
      return;
    }
    const chatId = update.chat.id.toString();
    const userId = update.new_chat_member.user.id.toString();
    const status = update.new_chat_member.status;
    const isMember =
      'is_member' in update.new_chat_member
        ? Boolean(update.new_chat_member.is_member)
        : undefined;

    await this.referralService.handleChatMemberUpdate(
      chatId,
      userId,
      status,
      isMember,
    );
  }

  @On('my_chat_member')
  async onMyChatMember(@Ctx() ctx: Context): Promise<void> {
    const update = ctx.myChatMember;
    if (!update) {
      return;
    }
    const chatId = update.chat.id.toString();
    const title = 'title' in update.chat && update.chat.title ? update.chat.title : '';
    const newStatus = update.new_chat_member.status;

    await this.referralService.handleBotChatMemberUpdate(
      chatId,
      title,
      newStatus,
    );
  }

  private async sendCaptcha(ctx: Context, userId: string): Promise<void> {
    const challenge = await this.captchaService.generateChallenge(userId);
    if (challenge.blocked) {
      await ctx.reply(UZ_TEXTS.captcha.blocked(challenge.remainingMinutes));
      return;
    }

    await ctx.reply(UZ_TEXTS.captcha.prompt(challenge.a, challenge.b), {
      parse_mode: 'HTML',
      reply_markup: buildCaptchaKeyboard(challenge.options),
    });
  }

  private async handleSubscriptionFlow(
    ctx: Context,
    userId: string,
    isAdmin: boolean,
  ): Promise<void> {
    const subCheck =
      await this.subscriptionService.checkUserSubscriptions(userId);

    if (subCheck.allSubscribed) {
      const activeContest = await this.contestService.getActiveContest();
      if (activeContest) {
        await this.referralService.activatePendingIfEligible(
          activeContest.id,
          userId,
        );
      }

      await ctx.reply(UZ_TEXTS.menu.welcomeMain, {
        reply_markup: buildMainMenuKeyboard(isAdmin),
      });
      return;
    }

    const text =
      subCheck.subscribedCount > 0
        ? UZ_TEXTS.subscription.partial(
            subCheck.total,
            subCheck.subscribedCount,
            subCheck.missingChannels.length,
          )
        : UZ_TEXTS.subscription.listPrompt;

    await ctx.reply(text, {
      reply_markup: buildSubscriptionKeyboard(subCheck.missingChannels),
    });
  }
}
