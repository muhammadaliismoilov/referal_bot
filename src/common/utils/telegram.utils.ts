import { Context, GrammyError } from 'grammy';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isValidTelegramUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isMessageNotModifiedError(err: unknown): boolean {
  return (
    err instanceof GrammyError &&
    err.error_code === 400 &&
    err.description.toLowerCase().includes('message is not modified')
  );
}

export function isPermanentDeliveryError(err: unknown): boolean {
  if (!(err instanceof GrammyError)) {
    return false;
  }
  if (err.error_code === 403) {
    return true;
  }
  if (err.error_code === 400) {
    const desc = err.description.toLowerCase();
    return (
      desc.includes('chat not found') ||
      desc.includes('user is deactivated') ||
      desc.includes('bot was blocked')
    );
  }
  return false;
}

export async function replyOrAnswer(
  ctx: Context,
  text: string,
  showAlert = true,
): Promise<void> {
  if (ctx.callbackQuery) {
    await ctx
      .answerCallbackQuery({ text, show_alert: showAlert })
      .catch(() => undefined);
  } else if (ctx.chat?.type === 'private') {
    await ctx.reply(text).catch(() => undefined);
  }
}

export async function safeEditMessageText(
  ctx: Context,
  text: string,
  extra?: Parameters<Context['editMessageText']>[1],
): Promise<void> {
  try {
    await ctx.editMessageText(text, extra);
  } catch (err) {
    if (isMessageNotModifiedError(err)) {
      return;
    }
    throw err;
  }
}

export function formatTashkent(date: Date, timeZone = 'Asia/Tashkent'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}.${get('month')}.${get('year')} ${get('hour')}:${get('minute')}`;
}

export function parseTashkentDate(raw: string, defaultTime = '00:00'): Date | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2}))?$/.exec(raw.trim());
  if (!m) return null;

  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const timeStr = m[4] && m[5] ? `${m[4]}:${m[5]}` : defaultTime;
  const tm = /^(\d{2}):(\d{2})$/.exec(timeStr);
  if (!tm) return null;
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  // Validate real calendar date (prevents JS rollover like 31.02.2026 -> 03.03.2026)
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const min = String(minute).padStart(2, '0');
  const dt = new Date(`${year}-${mm}-${dd}T${hh}:${min}:00+05:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Parses contest start/end input in Asia/Tashkent timezone:
 *   DD.MM.YYYY,DD.MM.YYYY,HH:mm
 * Example:
 *   25.12.2026,25.01.2027,23:55
 * Also accepts optional start time:
 *   25.12.2026 10:00,25.01.2027,23:55
 */
export function parseContestTimesInput(
  raw: string,
): { startsAt: Date; endsAt: Date } | null {
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length !== 3) {
    return null;
  }

  const [startPart, endDatePart, endTimePart] = parts;
  if (!/^\d{2}\.\d{2}\.\d{4}$/.test(endDatePart)) {
    return null;
  }
  if (!/^\d{2}:\d{2}$/.test(endTimePart)) {
    return null;
  }

  const startsAt = parseTashkentDate(startPart, '00:00');
  const endsAt = parseTashkentDate(`${endDatePart} ${endTimePart}`);

  if (!startsAt || !endsAt || endsAt <= startsAt) {
    return null;
  }

  return { startsAt, endsAt };
}

/**
 * Parses a single prize entry:
 *   "500 000 so'm | 123" -> { reward: "500 000 so'm", minReferrals: 123 }
 *   "Kitob"              -> { reward: "Kitob", minReferrals: 0 }
 */
export function parsePrizeInput(
  raw: string,
): { reward: string; minReferrals: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const pipeParts = trimmed.split('|').map((p) => p.trim());
  if (pipeParts.length > 2) return null;

  const reward = pipeParts[0];
  if (!reward || reward.length > 200) return null;

  let minReferrals = 0;
  if (pipeParts.length === 2) {
    if (!/^\d+$/.test(pipeParts[1])) return null;
    minReferrals = Number(pipeParts[1]);
    if (!Number.isSafeInteger(minReferrals) || minReferrals < 0) return null;
  }

  return { reward, minReferrals };
}
