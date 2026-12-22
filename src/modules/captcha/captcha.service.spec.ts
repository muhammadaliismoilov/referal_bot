import { CaptchaService } from './captcha.service';
import { RedisService } from '../../redis/redis.service';

describe('CaptchaService', () => {
  let service: CaptchaService;
  let redisMock: {
    ttl: jest.Mock;
    set: jest.Mock;
    getdel: jest.Mock;
    del: jest.Mock;
    incr: jest.Mock;
    expire: jest.Mock;
  };

  beforeEach(() => {
    redisMock = {
      ttl: jest.fn().mockResolvedValue(-2),
      set: jest.fn().mockResolvedValue('OK'),
      getdel: jest.fn(),
      del: jest.fn().mockResolvedValue(1),
      incr: jest.fn(),
      expire: jest.fn().mockResolvedValue(1),
    };
    service = new CaptchaService(redisMock as unknown as RedisService);
  });

  it('should generate a + b (2..12) with 4 distinct options and store in Redis with 120s TTL', async () => {
    const res = await service.generateChallenge('100');
    expect(res.blocked).toBe(false);
    if (res.blocked) return;

    expect(res.a).toBeGreaterThanOrEqual(2);
    expect(res.a).toBeLessThanOrEqual(12);
    expect(res.b).toBeGreaterThanOrEqual(2);
    expect(res.b).toBeLessThanOrEqual(12);
    expect(res.options).toHaveLength(4);
    expect(new Set(res.options).size).toBe(4);
    expect(res.options).toContain(res.a + res.b);

    expect(redisMock.set).toHaveBeenCalledWith(
      'captcha:ans:100',
      String(res.a + res.b),
      'EX',
      120,
    );
  });

  it('should pass on correct answer via GETDEL and clear attempts', async () => {
    redisMock.getdel.mockResolvedValue('14');
    const res = await service.verifyAnswer('100', 14);
    expect(res).toEqual({ status: 'passed' });
    expect(redisMock.getdel).toHaveBeenCalledWith('captcha:ans:100');
    expect(redisMock.del).toHaveBeenCalledWith('captcha:attempts:100');
  });

  it('should return expired when GETDEL returns null', async () => {
    redisMock.getdel.mockResolvedValue(null);
    const res = await service.verifyAnswer('100', 14);
    expect(res).toEqual({ status: 'expired' });
  });

  it('should block for 10 minutes after 3 wrong attempts', async () => {
    redisMock.getdel.mockResolvedValue('14');
    redisMock.incr.mockResolvedValueOnce(1);
    const r1 = await service.verifyAnswer('100', 10);
    expect(r1).toEqual({ status: 'wrong', attemptsLeft: 2 });

    redisMock.incr.mockResolvedValueOnce(2);
    const r2 = await service.verifyAnswer('100', 10);
    expect(r2).toEqual({ status: 'wrong', attemptsLeft: 1 });

    redisMock.incr.mockResolvedValueOnce(3);
    const r3 = await service.verifyAnswer('100', 10);
    expect(r3).toEqual({ status: 'blocked', remainingMinutes: 10 });
    expect(redisMock.set).toHaveBeenCalledWith(
      'captcha:blocked:100',
      '1',
      'EX',
      600,
    );
  });

  it('should reject challenge generation while user is blocked', async () => {
    redisMock.ttl.mockResolvedValue(350);
    const res = await service.generateChallenge('100');
    expect(res).toEqual({ blocked: true, remainingMinutes: 6 });
  });
});
