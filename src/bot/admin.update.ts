import { Injectable, Logger, UseGuards } from '@nestjs/common';
import {
  CallbackQuery,
  Ctx,
  Hears,
  Next,
  On,
  Update,
} from '@grammyjs/nestjs';
import { Context, NextFunction } from 'grammy';
import { GrammyRolesGuard } from '../auth/grammy-roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/role.enum';
import { RolesService } from '../auth/roles.service';
import { AdminService } from '../modules/admin/admin.service';
import { ContestService } from '../modules/contest/contest.service';
import { SubscriptionService } from '../modules/subscription/subscription.service';
import { RatingService } from '../modules/rating/rating.service';
import { ParticipantService } from '../modules/participant/participant.service';
import { BroadcastService } from '../modules/broadcast/broadcast.service';
import { UZ_TEXTS } from '../common/texts/uz';
import type { ContestPrize } from '../database/entities/contest.entity';
import type { AdminState } from '../modules/admin/admin.service';
import {
  escapeHtml,
  formatTashkent,
  isPermanentDeliveryError,
  parseContestTimesInput,
  parsePrizeInput,
  safeEditMessageText,
} from '../common/utils/telegram.utils';
import {
  buildAdminMainKeyboard,
  buildAdminsKeyboard,
  buildCancelAdminInputKeyboard,
  buildChannelsKeyboard,
  buildConfirmCancelKeyboard,
  buildContestChannelsWizardKeyboard,
  buildContestKeyboard,
  buildContestSummaryKeyboard,
  buildPrizeConfirmKeyboard,
  buildUserLookupActionKeyboard,
  buildWizardBackCancelKeyboard,
} from './keyboards/admin.keyboards';

interface ContestDraftState {
  startsAt: string;
  endsAt: string;
  minForMoney: number;
  minForBook: number;
  prizeCount: number;
  prizes: ContestPrize[];
  currentPlace?: number;
  pendingPrize?: ContestPrize;
  editingField?: boolean;
}

@Update()
@UseGuards(GrammyRolesGuard)
@Injectable()
export class AdminUpdate {
  private readonly logger = new Logger(AdminUpdate.name);

  constructor(
    private readonly rolesService: RolesService,
    private readonly adminService: AdminService,
    private readonly contestService: ContestService,
    private readonly subscriptionService: SubscriptionService,
    private readonly ratingService: RatingService,
    private readonly participantService: ParticipantService,
    private readonly broadcastService: BroadcastService,
  ) {}

  @Hears(UZ_TEXTS.menu.adminPanel)
  @Roles(Role.ADMIN)
  async onAdminPanel(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const isSuper = this.rolesService.isSuperAdmin(ctx.from.id.toString());
    await ctx.reply(UZ_TEXTS.admin.panelTitle, {
      parse_mode: 'HTML',
      reply_markup: buildAdminMainKeyboard(isSuper),
    });
  }

  @CallbackQuery('adm:home')
  @Roles(Role.ADMIN)
  async onAdminHome(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.clearState(ctx.from.id.toString());
    const isSuper = this.rolesService.isSuperAdmin(ctx.from.id.toString());
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.panelTitle, {
      parse_mode: 'HTML',
      reply_markup: buildAdminMainKeyboard(isSuper),
    });
  }

  @CallbackQuery('adm:cancel')
  @Roles(Role.ADMIN)
  async onAdminCancel(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.clearState(ctx.from.id.toString());
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.cancelledAction);
  }

  // --- CONTESTS ---
  @CallbackQuery('adm:contests')
  @Roles(Role.ADMIN)
  async onContests(@Ctx() ctx: Context): Promise<void> {
    if (ctx.from) {
      await this.adminService.clearState(ctx.from.id.toString());
    }
    const contest = await this.contestService.getLatestContest();
    await ctx.answerCallbackQuery();
    const text = contest
      ? UZ_TEXTS.admin.contestInfo(
          contest.id,
          contest.status,
          formatTashkent(contest.startsAt),
          formatTashkent(contest.endsAt),
          contest.minForMoney,
          contest.minForBook,
          contest.prizes ?? [],
        )
      : UZ_TEXTS.admin.noContestYet;

    await safeEditMessageText(ctx, text, {
      parse_mode: 'HTML',
      reply_markup: buildContestKeyboard(contest),
    });
  }

  @CallbackQuery('adm:contest:create')
  @Roles(Role.ADMIN)
  async onContestCreateStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    if (await this.adminService.hasActiveContest()) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.contestAlreadyActive,
        show_alert: true,
      });
      return;
    }

    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'contest_times',
    });
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.askContestTimes, {
      parse_mode: 'HTML',
      reply_markup: buildWizardBackCancelKeyboard(),
    });
  }

  // --- CONTEST WIZARD CALLBACKS ---
  @CallbackQuery('adm:cw:back')
  @Roles(Role.ADMIN)
  async onWizardBack(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    if (!state) {
      await ctx.answerCallbackQuery();
      await this.onContests(ctx);
      return;
    }

    const draft = this.getDraft(state);

    if (state.action === 'contest_times') {
      if (draft?.editingField) {
        draft.editingField = false;
        await ctx.answerCallbackQuery();
        await this.showContestSummaryStep(ctx, userId, draft, true);
        return;
      }
      await this.onContests(ctx);
      return;
    }

    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      await this.onContests(ctx);
      return;
    }

    await ctx.answerCallbackQuery();

    if (state.action === 'contest_thresholds') {
      if (draft.editingField) {
        draft.editingField = false;
        await this.showContestSummaryStep(ctx, userId, draft, true);
        return;
      }
      await this.adminService.setState(userId, {
        action: 'contest_times',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askContestTimes, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
      return;
    }

    if (state.action === 'contest_add_channel') {
      await this.showContestChannelsStep(ctx, userId, draft, true);
      return;
    }

    if (state.action === 'contest_channels') {
      if (draft.editingField) {
        draft.editingField = false;
        await this.showContestSummaryStep(ctx, userId, draft, true);
        return;
      }
      await this.adminService.setState(userId, {
        action: 'contest_thresholds',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askContestThresholds, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
      return;
    }

    if (state.action === 'contest_prize_count') {
      if (draft.editingField) {
        draft.editingField = false;
        await this.showContestSummaryStep(ctx, userId, draft, true);
        return;
      }
      await this.showContestChannelsStep(ctx, userId, draft, true);
      return;
    }

    if (state.action === 'contest_prize_confirm') {
      const place = draft.currentPlace ?? draft.pendingPrize?.place ?? 1;
      draft.pendingPrize = undefined;
      await this.showPrizeInputStep(ctx, userId, draft, place, true);
      return;
    }

    if (state.action === 'contest_prize_input') {
      if (draft.editingField) {
        draft.editingField = false;
        draft.currentPlace = undefined;
        await this.showContestSummaryStep(ctx, userId, draft, true);
        return;
      }
      const place = draft.currentPlace ?? 1;
      if (place > 1) {
        await this.showPrizeInputStep(ctx, userId, draft, place - 1, true);
        return;
      }
      await this.adminService.setState(userId, {
        action: 'contest_prize_count',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askPrizeCount, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
      return;
    }

    if (state.action === 'contest_summary') {
      if (draft.prizeCount > 0) {
        await this.showPrizeInputStep(
          ctx,
          userId,
          draft,
          draft.prizeCount,
          true,
        );
        return;
      }
      await this.adminService.setState(userId, {
        action: 'contest_prize_count',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askPrizeCount, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
      return;
    }

    await this.onContests(ctx);
  }

  @CallbackQuery('adm:cw:ch:add')
  @Roles(Role.ADMIN)
  async onWizardChannelAddStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    await this.adminService.setState(userId, {
      action: 'contest_add_channel',
      data: draft as unknown as Record<string, unknown>,
    });
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.askChannelInput, {
      parse_mode: 'HTML',
      reply_markup: buildWizardBackCancelKeyboard(),
    });
  }

  @CallbackQuery(/^adm:cw:ch:del:(\d+)$/)
  @Roles(Role.ADMIN)
  async onWizardChannelDelete(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:cw:ch:del:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;

    await this.adminService.removeChannel(Number(match[1]));
    await ctx.answerCallbackQuery({ text: UZ_TEXTS.admin.channelRemoved });
    await this.showContestChannelsStep(ctx, userId, draft, true);
  }

  @CallbackQuery('adm:cw:channels:done')
  @Roles(Role.ADMIN)
  async onWizardChannelsDone(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery();
    if (draft.editingField) {
      draft.editingField = false;
      await this.showContestSummaryStep(ctx, userId, draft, true);
      return;
    }

    await this.adminService.setState(userId, {
      action: 'contest_prize_count',
      data: draft as unknown as Record<string, unknown>,
    });
    await safeEditMessageText(ctx, UZ_TEXTS.admin.askPrizeCount, {
      parse_mode: 'HTML',
      reply_markup: buildWizardBackCancelKeyboard(),
    });
  }

  @CallbackQuery('adm:cw:prize:ok')
  @Roles(Role.ADMIN)
  async onWizardPrizeConfirm(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft || !draft.pendingPrize) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    const confirmed = draft.pendingPrize;
    draft.prizes = draft.prizes
      .filter((p) => p.place !== confirmed.place)
      .concat(confirmed)
      .sort((a, b) => a.place - b.place);
    draft.pendingPrize = undefined;

    await ctx.answerCallbackQuery();

    if (draft.editingField) {
      draft.editingField = false;
      draft.currentPlace = undefined;
      await this.showContestSummaryStep(ctx, userId, draft, true);
      return;
    }

    const nextPlace = this.findNextMissingPlace(draft);
    if (nextPlace !== null) {
      await this.showPrizeInputStep(ctx, userId, draft, nextPlace, true);
      return;
    }

    draft.currentPlace = undefined;
    await this.showContestSummaryStep(ctx, userId, draft, true);
  }

  @CallbackQuery('adm:cw:prize:retry')
  @Roles(Role.ADMIN)
  async onWizardPrizeRetry(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft || !draft.currentPlace) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    draft.pendingPrize = undefined;
    await ctx.answerCallbackQuery();
    await this.showPrizeInputStep(ctx, userId, draft, draft.currentPlace, true);
  }

  @CallbackQuery(/^adm:cw:edit:(times|thresholds|channels|count)$/)
  @Roles(Role.ADMIN)
  async onWizardEditField(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:cw:edit:(times|thresholds|channels|count)$/.exec(
            ctx.callbackQuery?.data || '',
          );
    if (!match) return;
    const field = match[1];
    draft.editingField = true;

    await ctx.answerCallbackQuery();
    if (field === 'times') {
      await this.adminService.setState(userId, {
        action: 'contest_times',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askContestTimes, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
    } else if (field === 'thresholds') {
      await this.adminService.setState(userId, {
        action: 'contest_thresholds',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askContestThresholds, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
    } else if (field === 'channels') {
      await this.showContestChannelsStep(ctx, userId, draft, true);
    } else {
      await this.adminService.setState(userId, {
        action: 'contest_prize_count',
        data: draft as unknown as Record<string, unknown>,
      });
      await safeEditMessageText(ctx, UZ_TEXTS.admin.askPrizeCount, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
    }
  }

  @CallbackQuery(/^adm:cw:edit:prize:(\d+)$/)
  @Roles(Role.ADMIN)
  async onWizardEditPrize(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:cw:edit:prize:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const place = Number(match[1]);

    draft.editingField = true;
    draft.pendingPrize = undefined;
    await ctx.answerCallbackQuery();
    await this.showPrizeInputStep(ctx, userId, draft, place, true);
  }

  @CallbackQuery(/^adm:cw:save:(draft|start)$/)
  @Roles(Role.ADMIN)
  async onWizardSaveContest(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const userId = ctx.from.id.toString();
    const state = await this.adminService.getState(userId);
    const draft = this.getDraft(state);
    if (!draft) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.wizardExpired,
        show_alert: true,
      });
      return;
    }

    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:cw:save:(draft|start)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const shouldStart = match[1] === 'start';

    if (shouldStart && (await this.adminService.hasActiveContest())) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.contestAlreadyActive,
        show_alert: true,
      });
      return;
    }

    const contest = await this.contestService.createDraftContest(
      new Date(draft.startsAt),
      new Date(draft.endsAt),
      draft.minForMoney,
      draft.minForBook,
      draft.prizes,
    );

    let activated = false;
    if (shouldStart) {
      activated = await this.contestService.activateContest(contest.id);
      if (activated) {
        contest.status = 'active' as typeof contest.status;
      }
    }

    await this.adminService.clearState(userId);
    this.logger.log(
      `Admin ${userId} created contest #${contest.id} (prizes=${draft.prizes.length}, started=${activated})`,
    );

    await ctx.answerCallbackQuery();
    const msg = activated
      ? UZ_TEXTS.admin.contestCreatedAndStarted(contest.id)
      : UZ_TEXTS.admin.contestCreated(contest.id);
    await safeEditMessageText(ctx, msg, {
      parse_mode: 'HTML',
      reply_markup: buildContestKeyboard(contest),
    });
  }

  @CallbackQuery(/^adm:contest:activate:(\d+)$/)
  @Roles(Role.ADMIN)
  async onContestActivate(@Ctx() ctx: Context): Promise<void> {
    const match = /^adm:contest:activate:(\d+)$/.exec(
      ctx.callbackQuery?.data || '',
    );
    if (!match) return;
    const contestId = Number(match[1]);

    const ok = await this.contestService.activateContest(contestId);
    if (!ok) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.contestAlreadyActive,
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(UZ_TEXTS.admin.contestActivated(contestId));
  }

  @CallbackQuery(/^adm:contest:stop:(\d+)$/)
  @Roles(Role.ADMIN)
  async onContestStop(@Ctx() ctx: Context): Promise<void> {
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:contest:stop:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const contestId = Number(match[1]);

    const active = await this.contestService.getActiveContest();
    if (!active || active.id !== contestId) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.contestAlreadyFinishing,
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.contestCheckingStarted(contestId), {
      parse_mode: 'HTML',
    });

    const chatId = ctx.chat?.id;
    const api = ctx.api;
    void this.contestService
      .finishContest(contestId)
      .then(async (res) => {
        if (!res.started || !chatId) return;
        await api.sendMessage(
          chatId,
          UZ_TEXTS.admin.contestFinishedSummary(
            contestId,
            res.confirmedPending,
            res.cancelledConfirmed,
          ),
          { parse_mode: 'HTML' },
        );
      })
      .catch((err) => {
        this.logger.error(
          `Failed to finish contest #${contestId}`,
          err instanceof Error ? err.stack : String(err),
        );
      });
  }

  // --- CHANNELS ---
  @CallbackQuery('adm:channels')
  @Roles(Role.ADMIN)
  async onChannels(@Ctx() ctx: Context): Promise<void> {
    if (ctx.from) {
      await this.adminService.clearState(ctx.from.id.toString());
    }
    const channels = await this.adminService.listActiveChannels();
    const locked = await this.adminService.hasActiveContest();
    await ctx.answerCallbackQuery();

    let text = '';
    if (channels.length === 0) {
      text = UZ_TEXTS.admin.noChannels;
    } else {
      text = UZ_TEXTS.admin.channelsTitle;
      channels.forEach((ch, idx) => {
        text += `${idx + 1}. <b>${escapeHtml(ch.title)}</b> (<code>${escapeHtml(ch.chatId)}</code>)\n🔗 ${escapeHtml(ch.inviteLink)}\n\n`;
      });
    }
    if (locked) {
      text += `\n${UZ_TEXTS.admin.channelsLocked}`;
    }

    await safeEditMessageText(ctx, text, {
      parse_mode: 'HTML',
      reply_markup: buildChannelsKeyboard(channels, locked),
    });
  }

  @CallbackQuery('adm:ch:add')
  @Roles(Role.ADMIN)
  async onChannelAddStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    if (await this.adminService.hasActiveContest()) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.channelsLocked,
        show_alert: true,
      });
      return;
    }

    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'add_channel',
    });
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(UZ_TEXTS.admin.askChannelInput, {
      parse_mode: 'HTML',
      reply_markup: buildCancelAdminInputKeyboard('adm:channels'),
    });
  }

  @CallbackQuery(/^adm:ch:del:(\d+)$/)
  @Roles(Role.ADMIN)
  async onChannelDelete(@Ctx() ctx: Context): Promise<void> {
    if (await this.adminService.hasActiveContest()) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.channelsLocked,
        show_alert: true,
      });
      return;
    }

    const match = /^adm:ch:del:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;

    await this.adminService.removeChannel(Number(match[1]));
    await ctx.answerCallbackQuery({ text: UZ_TEXTS.admin.channelRemoved });
    await this.onChannels(ctx);
  }

  // --- USER LOOKUP & BAN ---
  @CallbackQuery('adm:user_lookup')
  @Roles(Role.ADMIN)
  async onUserLookupStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'lookup_user',
    });
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(UZ_TEXTS.admin.askUserLookup, {
      parse_mode: 'HTML',
      reply_markup: buildCancelAdminInputKeyboard(),
    });
  }

  @CallbackQuery(/^adm:user:(ban|unban):(\d+)$/)
  @Roles(Role.ADMIN)
  async onUserBanToggle(@Ctx() ctx: Context): Promise<void> {
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:user:(ban|unban):(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const isBan = match[1] === 'ban';
    const targetUserId = match[2];

    const contest = await this.contestService.getInspectableContest();
    if (!contest) {
      await ctx.answerCallbackQuery({
        text: UZ_TEXTS.admin.noContestYet,
        show_alert: true,
      });
      return;
    }

    await this.adminService.setUserBan(contest.id, targetUserId, isBan);
    this.logger.log(
      `Admin ${ctx.from?.id} set isBanned=${isBan} for user=${targetUserId} in contest=#${contest.id}`,
    );
    await ctx.answerCallbackQuery({
      text: isBan ? UZ_TEXTS.admin.userBanned : UZ_TEXTS.admin.userUnbanned,
      show_alert: true,
    });
    await this.sendUserInspection(ctx, targetUserId, true);
  }

  // --- SUPER ADMIN MANAGEMENT ---
  @CallbackQuery('adm:admins')
  @Roles(Role.SUPER_ADMIN)
  async onAdminsList(@Ctx() ctx: Context): Promise<void> {
    if (ctx.from) {
      await this.adminService.clearState(ctx.from.id.toString());
    }
    const { superAdmins, dbAdmins } = await this.adminService.listAdmins();
    await ctx.answerCallbackQuery();

    let text = UZ_TEXTS.admin.adminsTitle;
    text += UZ_TEXTS.admin.superAdminsHeading;
    for (const a of superAdmins) {
      const tag = a.username ? ` (@${escapeHtml(a.username)})` : '';
      text += `• <code>${escapeHtml(a.id)}</code>${tag}\n`;
    }
    text += UZ_TEXTS.admin.addedAdminsHeading;
    if (dbAdmins.length === 0) {
      text += UZ_TEXTS.admin.noAddedAdmins;
    } else {
      for (const a of dbAdmins) {
        const tag = a.username ? ` (@${escapeHtml(a.username)})` : '';
        text += `• <code>${escapeHtml(a.userId)}</code>${tag}\n`;
      }
    }

    await safeEditMessageText(ctx, text, {
      parse_mode: 'HTML',
      reply_markup: buildAdminsKeyboard(),
    });
  }

  @CallbackQuery('adm:admin:add')
  @Roles(Role.SUPER_ADMIN)
  async onAdminAddStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'add_admin',
    });
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.askAdminId, {
      parse_mode: 'HTML',
      reply_markup: buildCancelAdminInputKeyboard('adm:admins'),
    });
  }

  @CallbackQuery('adm:admin:remove')
  @Roles(Role.SUPER_ADMIN)
  async onAdminRemoveStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'remove_admin',
    });
    await ctx.answerCallbackQuery();
    await safeEditMessageText(ctx, UZ_TEXTS.admin.askRemoveAdminId, {
      parse_mode: 'HTML',
      reply_markup: buildCancelAdminInputKeyboard('adm:admins'),
    });
  }

  // --- BROADCAST & DIRECT MESSAGE ---
  @CallbackQuery('adm:broadcast')
  @Roles(Role.ADMIN)
  async onBroadcastStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'broadcast_message',
    });
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(UZ_TEXTS.admin.askBroadcastMessage, {
      reply_markup: buildCancelAdminInputKeyboard(),
    });
  }

  @CallbackQuery(/^adm:user:msg:(\d+)$/)
  @Roles(Role.ADMIN)
  async onDirectMessageStart(@Ctx() ctx: Context): Promise<void> {
    if (!ctx.from) return;
    const match = /^adm:user:msg:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const targetUserId = match[1];

    await this.adminService.setState(ctx.from.id.toString(), {
      action: 'direct_message',
      data: { targetUserId },
    });
    await ctx.answerCallbackQuery();
    await ctx.reply(UZ_TEXTS.admin.askDirectMessage(targetUserId), {
      parse_mode: 'HTML',
      reply_markup: buildCancelAdminInputKeyboard(),
    });
  }

  @CallbackQuery(/^adm:bc:confirm:(\d+)$/)
  @Roles(Role.ADMIN)
  async onBroadcastConfirm(@Ctx() ctx: Context): Promise<void> {
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:bc:confirm:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const broadcastId = Number(match[1]);

    await ctx.answerCallbackQuery();
    const res = await this.broadcastService.startBroadcast(broadcastId);
    if (!res.started) {
      await safeEditMessageText(ctx, UZ_TEXTS.admin.broadcastAlreadyStarted);
      return;
    }
    this.logger.log(
      `Admin ${ctx.from?.id} started broadcast #${broadcastId} (${res.recipientCount} recipients)`,
    );
    await safeEditMessageText(
      ctx,
      UZ_TEXTS.admin.broadcastStarted(broadcastId, res.recipientCount),
      { parse_mode: 'HTML' },
    );
  }

  @CallbackQuery(/^adm:bc:cancel:(\d+)$/)
  @Roles(Role.ADMIN)
  async onBroadcastCancel(@Ctx() ctx: Context): Promise<void> {
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:bc:cancel:(\d+)$/.exec(ctx.callbackQuery?.data || '');
    if (!match) return;
    const broadcastId = Number(match[1]);

    const cancelled = await this.broadcastService.cancelBroadcast(broadcastId);
    await ctx.answerCallbackQuery();
    await safeEditMessageText(
      ctx,
      cancelled
        ? UZ_TEXTS.admin.cancelledAction
        : UZ_TEXTS.admin.broadcastCannotCancel,
    );
  }

  @CallbackQuery(/^adm:dm:confirm:(\d+):(-?\d+):(\d+)$/)
  @Roles(Role.ADMIN)
  async onDirectMessageConfirm(@Ctx() ctx: Context): Promise<void> {
    const match =
      ctx.match instanceof Array
        ? ctx.match
        : /^adm:dm:confirm:(\d+):(-?\d+):(\d+)$/.exec(
            ctx.callbackQuery?.data || '',
          );
    if (!match) return;
    const [, targetUserId, fromChatId, msgId] = match;

    await ctx.answerCallbackQuery();
    try {
      await ctx.api.copyMessage(
        Number(targetUserId),
        Number(fromChatId),
        Number(msgId),
      );
      await safeEditMessageText(ctx, UZ_TEXTS.admin.directMessageSent);
    } catch (err) {
      if (isPermanentDeliveryError(err)) {
        await this.participantService.markUserBlocked(targetUserId);
      }
      this.logger.warn(
        `Direct message to user=${targetUserId} failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      await safeEditMessageText(ctx, UZ_TEXTS.admin.directMessageFailed);
    }
  }

  // --- ADMIN FSM MESSAGE INPUT ---
  @On('message')
  async onAdminMessageInput(
    @Ctx() ctx: Context,
    @Next() next: NextFunction,
  ): Promise<void> {
    if (ctx.chat?.type !== 'private' || !ctx.from || !ctx.message) {
      await next();
      return;
    }

    const userId = ctx.from.id.toString();
    const isAdmin = await this.rolesService.isAdmin(userId);
    if (!isAdmin) {
      await next();
      return;
    }

    const state = await this.adminService.getState(userId);
    if (!state) {
      await next();
      return;
    }

    if (state.action === 'broadcast_message') {
      await this.adminService.clearState(userId);
      try {
        await ctx.api.copyMessage(
          ctx.chat.id,
          ctx.chat.id,
          ctx.message.message_id,
        );
      } catch (err) {
        this.logger.warn(
          `Broadcast preview copyMessage failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        await ctx.reply(UZ_TEXTS.admin.copyMessageFailed);
        return;
      }
      const broadcast = await this.broadcastService.createDraftBroadcast(
        userId,
        ctx.chat.id.toString(),
        ctx.message.message_id,
      );
      const count = await this.broadcastService.countEligibleUsers();
      const kb = buildConfirmCancelKeyboard(
        `adm:bc:confirm:${broadcast.id}`,
        `adm:bc:cancel:${broadcast.id}`,
      );
      await ctx.reply(UZ_TEXTS.admin.confirmBroadcast(count), {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
      return;
    }

    if (state.action === 'direct_message' && state.data?.targetUserId) {
      const targetUserId = String(state.data.targetUserId);
      await this.adminService.clearState(userId);
      try {
        await ctx.api.copyMessage(
          ctx.chat.id,
          ctx.chat.id,
          ctx.message.message_id,
        );
      } catch (err) {
        this.logger.warn(
          `Direct message preview copyMessage failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        await ctx.reply(UZ_TEXTS.admin.copyMessageFailed);
        return;
      }
      const kb = buildConfirmCancelKeyboard(
        `adm:dm:confirm:${targetUserId}:${ctx.chat.id}:${ctx.message.message_id}`,
        'adm:cancel',
      );
      await ctx.reply(UZ_TEXTS.admin.confirmDirectMessage(targetUserId), {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
      return;
    }

    if (!ctx.message.text) {
      await next();
      return;
    }

    const text = ctx.message.text.trim();

    if (state.action === 'contest_times') {
      const parsed = parseContestTimesInput(text);
      if (!parsed) {
        await ctx.reply(UZ_TEXTS.admin.invalidFormat);
        return;
      }
      const { startsAt, endsAt } = parsed;
      const existingDraft = this.getDraft(state);

      if (existingDraft?.editingField) {
        existingDraft.startsAt = startsAt.toISOString();
        existingDraft.endsAt = endsAt.toISOString();
        existingDraft.editingField = false;
        await this.showContestSummaryStep(ctx, userId, existingDraft, false);
        return;
      }

      const draft: ContestDraftState = {
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        minForMoney: 0,
        minForBook: 0,
        prizeCount: 0,
        prizes: [],
      };
      await this.adminService.setState(userId, {
        action: 'contest_thresholds',
        data: draft as unknown as Record<string, unknown>,
      });
      await ctx.reply(UZ_TEXTS.admin.askContestThresholds, {
        parse_mode: 'HTML',
        reply_markup: buildWizardBackCancelKeyboard(),
      });
      return;
    }

    if (state.action === 'contest_thresholds') {
      const m = /^(\d+)\s+(\d+)$/.exec(text);
      const draft = this.getDraft(state);
      if (!m || !draft) {
        await ctx.reply(UZ_TEXTS.admin.invalidFormat);
        return;
      }
      draft.minForMoney = Number(m[1]);
      draft.minForBook = Number(m[2]);

      if (draft.editingField) {
        draft.editingField = false;
        await this.showContestSummaryStep(ctx, userId, draft, false);
        return;
      }

      await this.showContestChannelsStep(ctx, userId, draft, false);
      return;
    }

    if (state.action === 'contest_add_channel') {
      const draft = this.getDraft(state);
      if (!draft) {
        await this.adminService.clearState(userId);
        await ctx.reply(UZ_TEXTS.admin.wizardExpired);
        return;
      }
      const parts = text.split(/\s+/);
      const result = await this.adminService.addChannel(parts[0], parts[1]);
      if (!result.ok) {
        await ctx.reply(
          result.reason === 'invalid_link'
            ? UZ_TEXTS.admin.invalidInviteLink
            : UZ_TEXTS.admin.botNotAdminInChannel,
        );
        return;
      }
      this.logger.log(
        `Admin ${userId} added channel=${result.channel.chatId} during contest wizard`,
      );
      await ctx.reply(
        UZ_TEXTS.admin.channelAdded(result.channel.title, result.channel.chatId),
        { parse_mode: 'HTML' },
      );
      await this.showContestChannelsStep(ctx, userId, draft, false);
      return;
    }

    if (state.action === 'contest_prize_count') {
      const draft = this.getDraft(state);
      if (!draft) {
        await this.adminService.clearState(userId);
        await ctx.reply(UZ_TEXTS.admin.wizardExpired);
        return;
      }
      if (!/^\d+$/.test(text)) {
        await ctx.reply(UZ_TEXTS.admin.invalidPrizeCount);
        return;
      }
      const count = Number(text);
      if (!Number.isSafeInteger(count) || count < 0 || count > 50) {
        await ctx.reply(UZ_TEXTS.admin.invalidPrizeCount);
        return;
      }

      draft.prizeCount = count;
      draft.prizes = draft.prizes.filter((p) => p.place <= count);
      draft.pendingPrize = undefined;
      const wasEditing = Boolean(draft.editingField);
      draft.editingField = false;

      if (count === 0) {
        draft.currentPlace = undefined;
        await this.showContestSummaryStep(ctx, userId, draft, false);
        return;
      }

      const nextMissing = this.findNextMissingPlace(draft);
      if (wasEditing && nextMissing === null) {
        await this.showContestSummaryStep(ctx, userId, draft, false);
        return;
      }

      await this.showPrizeInputStep(ctx, userId, draft, nextMissing ?? 1, false);
      return;
    }

    if (state.action === 'contest_prize_input') {
      const draft = this.getDraft(state);
      if (!draft || !draft.currentPlace) {
        await this.adminService.clearState(userId);
        await ctx.reply(UZ_TEXTS.admin.wizardExpired);
        return;
      }
      const parsed = parsePrizeInput(text);
      if (!parsed) {
        await ctx.reply(UZ_TEXTS.admin.invalidFormat);
        return;
      }

      const prize: ContestPrize = {
        place: draft.currentPlace,
        reward: parsed.reward,
        minReferrals: parsed.minReferrals,
      };
      draft.pendingPrize = prize;
      await this.adminService.setState(userId, {
        action: 'contest_prize_confirm',
        data: draft as unknown as Record<string, unknown>,
      });
      await ctx.reply(UZ_TEXTS.admin.confirmPrizeForPlace(prize), {
        parse_mode: 'HTML',
        reply_markup: buildPrizeConfirmKeyboard(),
      });
      return;
    }

    if (state.action === 'add_channel') {
      const parts = text.split(/\s+/);
      const chatIdentifier = parts[0];
      const inviteLink = parts[1];
      const result = await this.adminService.addChannel(
        chatIdentifier,
        inviteLink,
      );
      if (!result.ok) {
        await ctx.reply(
          result.reason === 'invalid_link'
            ? UZ_TEXTS.admin.invalidInviteLink
            : UZ_TEXTS.admin.botNotAdminInChannel,
        );
        return;
      }
      await this.adminService.clearState(userId);
      this.logger.log(
        `Admin ${userId} added channel=${result.channel.chatId}`,
      );
      await ctx.reply(
        UZ_TEXTS.admin.channelAdded(result.channel.title, result.channel.chatId),
        { parse_mode: 'HTML' },
      );
      return;
    }

    if (state.action === 'lookup_user') {
      await this.adminService.clearState(userId);
      await this.sendUserInspection(ctx, text, false);
      return;
    }

    if (state.action === 'add_admin' || state.action === 'remove_admin') {
      if (!this.rolesService.isSuperAdmin(userId)) {
        await this.adminService.clearState(userId);
        await ctx.reply(UZ_TEXTS.common.accessDenied);
        return;
      }

      const isUsername = /^@?[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(text);
      const isNumericId = /^\d+$/.test(text);
      if (!isUsername && !isNumericId) {
        await ctx.reply(UZ_TEXTS.admin.invalidFormat);
        return;
      }

      const targetUser = await this.adminService.lookupUser(text);

      if (state.action === 'add_admin') {
        if (!targetUser) {
          await ctx.reply(UZ_TEXTS.admin.adminUserNotFound);
          return;
        }
        const label = targetUser.username
          ? `@${targetUser.username}`
          : targetUser.fullName;
        await this.adminService.addAdmin(targetUser.id, userId);
        await this.adminService.clearState(userId);
        this.logger.log(
          `Super admin ${userId} added admin=${targetUser.id} (${label})`,
        );
        await ctx.reply(UZ_TEXTS.admin.adminAdded(label, targetUser.id), {
          parse_mode: 'HTML',
        });
      } else {
        const targetId = targetUser?.id ?? (isNumericId ? text : null);
        if (!targetId) {
          await ctx.reply(UZ_TEXTS.admin.adminUserNotFound);
          return;
        }
        const label = targetUser
          ? targetUser.username
            ? `@${targetUser.username}`
            : targetUser.fullName
          : text;
        const res = await this.adminService.removeAdmin(targetId);
        await this.adminService.clearState(userId);
        if (res === 'removed') {
          this.logger.log(
            `Super admin ${userId} removed admin=${targetId} (${label})`,
          );
        }
        const replyText =
          res === 'super_admin'
            ? UZ_TEXTS.admin.cannotRemoveSuperAdmin
            : res === 'not_found'
              ? UZ_TEXTS.admin.adminNotInList
              : UZ_TEXTS.admin.adminRemoved(label, targetId);
        await ctx.reply(replyText, { parse_mode: 'HTML' });
      }
      return;
    }

    await next();
  }

  private getDraft(state: AdminState | null): ContestDraftState | null {
    if (!state?.data || !state.data.startsAt || !state.data.endsAt) {
      return null;
    }
    const d = state.data;
    return {
      startsAt: String(d.startsAt),
      endsAt: String(d.endsAt),
      minForMoney: Number(d.minForMoney ?? 0),
      minForBook: Number(d.minForBook ?? 0),
      prizeCount: Number(d.prizeCount ?? 0),
      prizes: Array.isArray(d.prizes) ? (d.prizes as ContestPrize[]) : [],
      currentPlace:
        typeof d.currentPlace === 'number' ? d.currentPlace : undefined,
      pendingPrize: d.pendingPrize as ContestPrize | undefined,
      editingField: Boolean(d.editingField),
    };
  }

  private findNextMissingPlace(draft: ContestDraftState): number | null {
    const filled = new Set(draft.prizes.map((p) => p.place));
    for (let i = 1; i <= draft.prizeCount; i++) {
      if (!filled.has(i)) return i;
    }
    return null;
  }

  private async showContestChannelsStep(
    ctx: Context,
    userId: string,
    draft: ContestDraftState,
    edit: boolean,
  ): Promise<void> {
    await this.adminService.setState(userId, {
      action: 'contest_channels',
      data: draft as unknown as Record<string, unknown>,
    });
    const channels = await this.adminService.listActiveChannels();
    const channelsText =
      channels.length === 0
        ? UZ_TEXTS.admin.noChannels
        : channels
            .map(
              (ch, idx) =>
                `${idx + 1}. <b>${escapeHtml(ch.title)}</b> (<code>${escapeHtml(ch.chatId)}</code>)`,
            )
            .join('\n');

    const text = UZ_TEXTS.admin.askContestChannels(channelsText);
    const kb = buildContestChannelsWizardKeyboard(channels);
    if (edit) {
      await safeEditMessageText(ctx, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } else {
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
    }
  }

  private async showPrizeInputStep(
    ctx: Context,
    userId: string,
    draft: ContestDraftState,
    place: number,
    edit: boolean,
  ): Promise<void> {
    draft.currentPlace = place;
    draft.pendingPrize = undefined;
    await this.adminService.setState(userId, {
      action: 'contest_prize_input',
      data: draft as unknown as Record<string, unknown>,
    });
    const text = UZ_TEXTS.admin.askPrizeForPlace(place);
    const kb = buildWizardBackCancelKeyboard();
    if (edit) {
      await safeEditMessageText(ctx, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } else {
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
    }
  }

  private async showContestSummaryStep(
    ctx: Context,
    userId: string,
    draft: ContestDraftState,
    edit: boolean,
  ): Promise<void> {
    await this.adminService.setState(userId, {
      action: 'contest_summary',
      data: draft as unknown as Record<string, unknown>,
    });
    const channels = await this.adminService.listActiveChannels();
    const canStartNow = !(await this.adminService.hasActiveContest());
    const text = UZ_TEXTS.admin.contestWizardSummary({
      startsAt: formatTashkent(new Date(draft.startsAt)),
      endsAt: formatTashkent(new Date(draft.endsAt)),
      minForMoney: draft.minForMoney,
      minForBook: draft.minForBook,
      channels,
      prizes: draft.prizes,
    });
    const kb = buildContestSummaryKeyboard(draft.prizeCount, canStartNow);
    if (edit) {
      await safeEditMessageText(ctx, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } else {
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
    }
  }

  private async sendUserInspection(
    ctx: Context,
    query: string,
    edit: boolean,
  ): Promise<void> {
    const user = await this.adminService.lookupUser(query);
    if (!user) {
      await ctx.reply(UZ_TEXTS.admin.userNotFound);
      return;
    }

    const contest = await this.contestService.getInspectableContest();
    const participant = contest
      ? await this.participantService.findParticipant(contest.id, user.id)
      : null;

    const stats = contest
      ? await this.ratingService.getUserStats(contest.id, user.id)
      : { confirmed: 0, pending: 0, cancelled: 0 };

    let subSummary: string = UZ_TEXTS.admin.subCheckFailed;
    try {
      const subCheck = await this.subscriptionService.checkUserSubscriptions(
        user.id,
      );
      subSummary = UZ_TEXTS.admin.subCheckCount(
        subCheck.subscribedCount,
        subCheck.total,
      );
    } catch {
      subSummary = UZ_TEXTS.admin.subCheckFailed;
    }

    const msg = UZ_TEXTS.admin.userInspectionSummary({
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      isBlocked: user.isBlocked,
      subSummary,
      contestId: contest?.id,
      status: participant?.status,
      captchaPassed: participant?.captchaPassed,
      wasMemberBefore: participant?.wasMemberBefore,
      isBanned: participant?.isBanned,
      confirmed: stats.confirmed,
      pending: stats.pending,
      cancelled: stats.cancelled,
      hasParticipant: Boolean(participant),
    });

    const kb = buildUserLookupActionKeyboard(
      user.id,
      participant?.isBanned ?? false,
      Boolean(participant),
    );

    if (edit) {
      await safeEditMessageText(ctx, msg, { parse_mode: 'HTML', reply_markup: kb });
    } else {
      await ctx.reply(msg, { parse_mode: 'HTML', reply_markup: kb });
    }
  }
}
