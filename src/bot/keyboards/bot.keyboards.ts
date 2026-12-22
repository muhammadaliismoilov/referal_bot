import { InlineKeyboard, Keyboard } from 'grammy';
import { ChannelEntity } from '../../database/entities';
import { UZ_TEXTS } from '../../common/texts/uz';

export function buildMainMenuKeyboard(isAdmin: boolean): Keyboard {
  const kb = new Keyboard()
    .text(UZ_TEXTS.menu.myResult)
    .text(UZ_TEXTS.menu.myLink)
    .row()
    .text(UZ_TEXTS.menu.rating)
    .text(UZ_TEXTS.menu.rules);

  if (isAdmin) {
    kb.row().text(UZ_TEXTS.menu.adminPanel);
  }

  return kb.resized();
}

export function buildCaptchaKeyboard(options: number[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  options.forEach((opt, idx) => {
    kb.text(String(opt), `cap:${opt}`);
    if (idx === 1) {
      kb.row();
    }
  });
  return kb;
}

export function buildSubscriptionKeyboard(
  channels: ChannelEntity[],
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const ch of channels) {
    kb.url(ch.title, ch.inviteLink).row();
  }
  kb.text(UZ_TEXTS.subscription.checkButton, 'check_sub');
  return kb;
}
