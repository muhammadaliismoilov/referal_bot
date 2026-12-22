import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { DataSource } from 'typeorm';
import { RedisService } from './redis/redis.service';

@Controller('health')
export class AppController {
  constructor(
    private readonly redis: RedisService,
    private readonly dataSource: DataSource,
  ) {}

  @Get()
  async check(@Res() res: Response): Promise<void> {
    let redisUp = false;
    let dbUp = false;

    try {
      const pong = await this.redis.ping();
      redisUp = pong === 'PONG';
    } catch {
      redisUp = false;
    }

    try {
      await this.dataSource.query('SELECT 1');
      dbUp = true;
    } catch {
      dbUp = false;
    }

    const healthy = redisUp && dbUp;
    res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json({
      status: healthy ? 'ok' : 'degraded',
      redis: redisUp ? 'up' : 'down',
      database: dbUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    });
  }
}
