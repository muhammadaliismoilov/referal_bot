import { ForbiddenException, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { BullModule } from '@nestjs/bullmq';
import { NestjsGrammyModule } from '@grammyjs/nestjs';
import configuration from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { RedisModule } from './redis/redis.module';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { BotModule } from './bot/bot.module';
import { AppController } from './app.controller';
import { ALLOWED_UPDATES } from './common/constants/telegram.constants';
import { UZ_TEXTS } from './common/texts/uz';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
    }),
    RedisModule,
    DatabaseModule,
    AuthModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('database.host'),
        port: config.get<number>('database.port'),
        username: config.get<string>('database.username'),
        password: config.get<string>('database.password'),
        database: config.get<string>('database.database'),
        autoLoadEntities: true,
        synchronize: false,
        migrationsRun: false,
        logging: config.get<string>('nodeEnv') === 'development' ? ['error', 'warn'] : ['error'],
      }),
    }),
    ScheduleModule.forRoot(),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('redis.host'),
          port: config.get<number>('redis.port'),
          password: config.get<string>('redis.password') || undefined,
        },
      }),
    }),
    NestjsGrammyModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isProd = config.get<string>('nodeEnv') === 'production';
        const logger = new Logger('GrammyBot');

        return {
          token: config.getOrThrow<string>('bot.token'),
          useWebhook: isProd,
          pollingOptions: isProd
            ? false
            : {
                allowed_updates: [...ALLOWED_UPDATES],
                drop_pending_updates: false,
              },
          middlewares: [
            async (ctx, next) => {
              try {
                await next();
              } catch (err) {
                if (
                  err instanceof ForbiddenException &&
                  err.message === 'Forbidden resource'
                ) {
                  // Guards already replied with the user-facing denial/captcha prompt
                  return;
                }
                logger.error(
                  `Bot update error (update_id=${ctx.update.update_id})`,
                  err instanceof Error ? err.stack : String(err),
                );
                if (ctx.chat?.type === 'private') {
                  await ctx
                    .reply(UZ_TEXTS.common.errorGeneric)
                    .catch(() => undefined);
                }
              }
            },
          ],
        };
      },
    }),
    BotModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
