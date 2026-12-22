import { GrammyError } from 'grammy';
import {
  escapeHtml,
  formatTashkent,
  isPermanentDeliveryError,
  isValidTelegramUrl,
  parseContestTimesInput,
  parsePrizeInput,
  parseTashkentDate,
} from './telegram.utils';

describe('telegram.utils', () => {
  describe('escapeHtml', () => {
    it('escapes HTML special characters safely', () => {
      expect(escapeHtml('<b>Ali & Vali</b> "1"')).toBe(
        '&lt;b&gt;Ali &amp; Vali&lt;/b&gt; &quot;1&quot;',
      );
    });
  });

  describe('isValidTelegramUrl', () => {
    it('accepts valid http/https URLs and rejects invalid strings', () => {
      expect(isValidTelegramUrl('https://t.me/+AbCdEfG')).toBe(true);
      expect(isValidTelegramUrl('https://t.me/mychannel')).toBe(true);
      expect(isValidTelegramUrl('javascript:alert(1)')).toBe(false);
      expect(isValidTelegramUrl('not-a-url')).toBe(false);
    });
  });

  describe('parseTashkentDate & formatTashkent', () => {
    it('parses valid DD.MM.YYYY [HH:mm] dates and rejects impossible calendar dates', () => {
      const valid = parseTashkentDate('22.12.2026 10:30');
      expect(valid).not.toBeNull();
      expect(valid?.toISOString()).toBe('2026-12-22T05:30:00.000Z');
      expect(formatTashkent(valid!)).toBe('22.12.2026 10:30');

      const dateOnly = parseTashkentDate('25.12.2026');
      expect(dateOnly?.toISOString()).toBe('2026-12-24T19:00:00.000Z');

      expect(parseTashkentDate('31.02.2026 10:00')).toBeNull();
      expect(parseTashkentDate('31.04.2026 12:00')).toBeNull();
      expect(parseTashkentDate('01.13.2026 12:00')).toBeNull();
      expect(parseTashkentDate('01.12.2026 25:00')).toBeNull();
      expect(parseTashkentDate('2026-12-22 10:30')).toBeNull();
      expect(parseTashkentDate('invalid')).toBeNull();
    });
  });

  describe('parseContestTimesInput', () => {
    it('parses DD.MM.YYYY,DD.MM.YYYY,HH:mm format and optional start time', () => {
      const res = parseContestTimesInput('25.12.2026,25.01.2027,23:55');
      expect(res).not.toBeNull();
      expect(res?.startsAt.toISOString()).toBe('2026-12-24T19:00:00.000Z');
      expect(res?.endsAt.toISOString()).toBe('2027-01-25T18:55:00.000Z');

      const withStartTime = parseContestTimesInput(
        '25.12.2026 10:00, 25.01.2027, 23:55',
      );
      expect(withStartTime?.startsAt.toISOString()).toBe('2026-12-25T05:00:00.000Z');
      expect(withStartTime?.endsAt.toISOString()).toBe('2027-01-25T18:55:00.000Z');

      expect(parseContestTimesInput('25.01.2027,25.12.2026,23:55')).toBeNull();
      expect(parseContestTimesInput('31.02.2026,25.01.2027,23:55')).toBeNull();
      expect(parseContestTimesInput('25.12.2026,25.01.2027')).toBeNull();
    });
  });

  describe('parsePrizeInput', () => {
    it('parses reward with optional minimum referrals', () => {
      expect(parsePrizeInput("500 000 so'm | 123")).toEqual({
        reward: "500 000 so'm",
        minReferrals: 123,
      });
      expect(parsePrizeInput('Kitob')).toEqual({
        reward: 'Kitob',
        minReferrals: 0,
      });
      expect(parsePrizeInput('iPhone 15 | 0')).toEqual({
        reward: 'iPhone 15',
        minReferrals: 0,
      });
      expect(parsePrizeInput('')).toBeNull();
      expect(parsePrizeInput('500 000 | abc')).toBeNull();
      expect(parsePrizeInput('500 | 10 | 20')).toBeNull();
    });
  });

  describe('isPermanentDeliveryError', () => {
    const makeErr = (code: number, description: string) =>
      new GrammyError(description, { ok: false, error_code: code, description }, 'copyMessage', {});

    it('detects 403 and permanent 400 delivery failures', () => {
      expect(isPermanentDeliveryError(makeErr(403, 'Forbidden: bot was blocked by the user'))).toBe(true);
      expect(isPermanentDeliveryError(makeErr(400, 'Bad Request: chat not found'))).toBe(true);
      expect(isPermanentDeliveryError(makeErr(400, 'Bad Request: user is deactivated'))).toBe(true);
      expect(isPermanentDeliveryError(makeErr(429, 'Too Many Requests'))).toBe(false);
      expect(isPermanentDeliveryError(makeErr(500, 'Internal error'))).toBe(false);
    });
  });
});
