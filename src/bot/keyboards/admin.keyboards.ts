import { InlineKeyboard } from 'grammy';
import { ChannelEntity, ContestEntity } from '../../database/entities';
import { ContestStatus } from '../../database/enums/database.enums';
import { UZ_TEXTS } from '../../common/texts/uz';

export function buildAdminMainKeyboard(isSuperAdmin: boolean): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(UZ_TEXTS.admin.btnContests, 'adm:contests')
    .text(UZ_TEXTS.admin.btnChannels, 'adm:channels')
    .row()
    .text(UZ_TEXTS.admin.btnUserLookup, 'adm:user_lookup')
    .text(UZ_TEXTS.admin.btnBroadcast, 'adm:broadcast');

  if (isSuperAdmin) {
    kb.row().text(UZ_TEXTS.admin.btnAdmins, 'adm:admins');
  }

  return kb;
}

export function buildContestKeyboard(contest: ContestEntity | null): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (!contest || contest.status === ContestStatus.FINISHED) {
    kb.text(UZ_TEXTS.admin.btnCreateContest, 'adm:contest:create').row();
  } else if (contest.status === ContestStatus.DRAFT) {
    kb.text(UZ_TEXTS.admin.btnActivateContest, `adm:contest:activate:${contest.id}`).row();
  } else if (contest.status === ContestStatus.ACTIVE) {
    kb.text(UZ_TEXTS.admin.btnStopContest, `adm:contest:stop:${contest.id}`).row();
  }
  kb.text(UZ_TEXTS.common.back, 'adm:home');
  return kb;
}

export function buildChannelsKeyboard(
  channels: ChannelEntity[],
  locked: boolean,
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (!locked) {
    for (const ch of channels) {
      kb.text(`${UZ_TEXTS.admin.btnRemoveChannel}: ${ch.title}`, `adm:ch:del:${ch.id}`).row();
    }
    kb.text(UZ_TEXTS.admin.btnAddChannel, 'adm:ch:add').row();
  }
  kb.text(UZ_TEXTS.common.back, 'adm:home');
  return kb;
}

export function buildUserLookupActionKeyboard(
  userId: string,
  isBanned: boolean,
  hasParticipant: boolean,
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (hasParticipant) {
    if (isBanned) {
      kb.text(UZ_TEXTS.admin.btnUnbanUser, `adm:user:unban:${userId}`).row();
    } else {
      kb.text(UZ_TEXTS.admin.btnBanUser, `adm:user:ban:${userId}`).row();
    }
  }
  kb.text(UZ_TEXTS.admin.btnSendDirectMsg, `adm:user:msg:${userId}`).row();
  kb.text(UZ_TEXTS.common.back, 'adm:home');
  return kb;
}

export function buildAdminsKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(UZ_TEXTS.admin.btnAddAdmin, 'adm:admin:add')
    .text(UZ_TEXTS.admin.btnRemoveAdmin, 'adm:admin:remove')
    .row()
    .text(UZ_TEXTS.common.back, 'adm:home');
}

export function buildCancelAdminInputKeyboard(
  backCallback = 'adm:home',
): InlineKeyboard {
  return new InlineKeyboard()
    .text(UZ_TEXTS.common.back, backCallback)
    .text(UZ_TEXTS.common.cancel, 'adm:cancel');
}

export function buildWizardBackCancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(UZ_TEXTS.common.back, 'adm:cw:back')
    .text(UZ_TEXTS.common.cancel, 'adm:cancel');
}

export function buildConfirmCancelKeyboard(
  confirmCallback: string,
  cancelCallback: string,
): InlineKeyboard {
  return new InlineKeyboard()
    .text(UZ_TEXTS.common.confirm, confirmCallback)
    .text(UZ_TEXTS.common.cancel, cancelCallback);
}

export function buildContestChannelsWizardKeyboard(
  channels: ChannelEntity[],
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const ch of channels) {
    kb.text(`${UZ_TEXTS.admin.btnRemoveChannel}: ${ch.title}`, `adm:cw:ch:del:${ch.id}`).row();
  }
  kb.text(UZ_TEXTS.admin.btnAddChannel, 'adm:cw:ch:add').row();
  kb.text(
    channels.length > 0
      ? UZ_TEXTS.admin.btnContinueWithChannels
      : UZ_TEXTS.admin.btnContinueWithoutChannels,
    'adm:cw:channels:done',
  ).row();
  kb.text(UZ_TEXTS.common.back, 'adm:cw:back')
    .text(UZ_TEXTS.common.cancel, 'adm:cancel');
  return kb;
}

export function buildPrizeConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(UZ_TEXTS.common.confirm, 'adm:cw:prize:ok')
    .text(UZ_TEXTS.admin.btnEditPrize, 'adm:cw:prize:retry')
    .row()
    .text(UZ_TEXTS.common.back, 'adm:cw:back')
    .text(UZ_TEXTS.common.cancel, 'adm:cancel');
}

export function buildContestSummaryKeyboard(
  prizeCount: number,
  canStartNow: boolean,
): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(UZ_TEXTS.admin.btnEditTimes, 'adm:cw:edit:times')
    .text(UZ_TEXTS.admin.btnEditThresholds, 'adm:cw:edit:thresholds')
    .row()
    .text(UZ_TEXTS.admin.btnEditChannels, 'adm:cw:edit:channels')
    .text(UZ_TEXTS.admin.btnEditPrizeCount, 'adm:cw:edit:count');

  for (let i = 1; i <= prizeCount; i++) {
    if ((i - 1) % 3 === 0) kb.row();
    kb.text(`🎁 ${i}-o‘rin`, `adm:cw:edit:prize:${i}`);
  }

  kb.row();
  if (canStartNow) {
    kb.text(UZ_TEXTS.admin.btnConfirmAndStartContest, 'adm:cw:save:start').row();
  }
  kb.text(UZ_TEXTS.admin.btnConfirmAndSaveDraft, 'adm:cw:save:draft').row();
  kb.text(UZ_TEXTS.common.back, 'adm:cw:back')
    .text(UZ_TEXTS.common.cancel, 'adm:cancel');
  return kb;
}
