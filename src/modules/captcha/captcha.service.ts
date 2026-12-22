import { Injectable } from '@nestjs/common';
import { randomInt as cryptoRandomInt } from 'crypto';
import { RedisService } from '../../redis/redis.service';

export type CaptchaChallengeResult =
  | { blocked: true; remainingMinutes: number }
  | { blocked: false; a: number; b: number; options: number[] };

export type CaptchaVerifyResult =
  | { status: 'passed' }
  | { status: 'expired' }
  | { status: 'wrong'; attemptsLeft: number }
  | { status: 'blocked'; remainingMinutes: number };

const CAPTCHA_TTL_SECONDS = 120;
const CAPTCHA_BLOCK_SECONDS = 600;
const MAX_ATTEMPTS = 3;

@Injectable()
export class CaptchaService {
  constructor(private readonly redis: RedisService) {}

  private answerKey(userId: string): string {
    return `captcha:ans:${userId}`;
  }

  private attemptsKey(userId: string): string {
    return `captcha:attempts:${userId}`;
  }

  private blockKey(userId: string): string {
    return `captcha:blocked:${userId}`;
  }

  private randomInt(min: number, max: number): number {
    return cryptoRandomInt(min, max + 1);
  }

  private shuffle<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = cryptoRandomInt(0, i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async getBlockRemainingMinutes(userId: string): Promise<number | null> {
    const ttl = await this.redis.ttl(this.blockKey(userId));
    if (ttl > 0) {
      return Math.ceil(ttl / 60);
    }
    return null;
  }

  async generateChallenge(userId: string): Promise<CaptchaChallengeResult> {
    const remainingMinutes = await this.getBlockRemainingMinutes(userId);
    if (remainingMinutes !== null) {
      return { blocked: true, remainingMinutes };
    }

    const a = this.randomInt(2, 12);
    const b = this.randomInt(2, 12);
    const answer = a + b;

    const optionSet = new Set<number>([answer]);
    while (optionSet.size < 4) {
      const offset = this.randomInt(-6, 6);
      const candidate = answer + offset;
      if (candidate >= 2 && candidate !== answer) {
        optionSet.add(candidate);
      }
    }

    const options = this.shuffle(Array.from(optionSet));
    await this.redis.set(
      this.answerKey(userId),
      answer.toString(),
      'EX',
      CAPTCHA_TTL_SECONDS,
    );

    return { blocked: false, a, b, options };
  }

  async verifyAnswer(
    userId: string,
    selectedAnswer: number,
  ): Promise<CaptchaVerifyResult> {
    const remainingMinutes = await this.getBlockRemainingMinutes(userId);
    if (remainingMinutes !== null) {
      return { status: 'blocked', remainingMinutes };
    }

    const stored = await this.redis.getdel(this.answerKey(userId));
    if (stored === null) {
      return { status: 'expired' };
    }

    if (Number(stored) === selectedAnswer) {
      await this.redis.del(this.attemptsKey(userId));
      return { status: 'passed' };
    }

    const attempts = await this.redis.incr(this.attemptsKey(userId));
    if (attempts === 1) {
      await this.redis.expire(this.attemptsKey(userId), CAPTCHA_BLOCK_SECONDS);
    }

    if (attempts >= MAX_ATTEMPTS) {
      await this.redis.set(
        this.blockKey(userId),
        '1',
        'EX',
        CAPTCHA_BLOCK_SECONDS,
      );
      await this.redis.del(this.attemptsKey(userId));
      return {
        status: 'blocked',
        remainingMinutes: Math.ceil(CAPTCHA_BLOCK_SECONDS / 60),
      };
    }

    return { status: 'wrong', attemptsLeft: MAX_ATTEMPTS - attempts };
  }
}
