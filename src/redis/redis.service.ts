import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);

  constructor(configService: ConfigService) {
    super({
      host: configService.get<string>('redis.host', 'localhost'),
      port: configService.get<number>('redis.port', 6379),
      password: configService.get<string>('redis.password') || undefined,
      maxRetriesPerRequest: null,
    });

    this.on('connect', () => {
      this.logger.log('Redis connected');
    });

    this.on('error', (err) => {
      this.logger.error('Redis connection error', err.stack);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.quit();
  }
}
