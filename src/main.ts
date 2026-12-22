import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DEFAULT_BOT_NAME } from '@grammyjs/nestjs';
import { Bot, webhookCallback } from 'grammy';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ALLOWED_UPDATES } from './common/constants/telegram.constants';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('nodeEnv', 'development');
  const port = configService.get<number>('port', 3000);

  if (nodeEnv === 'production') {
    const bot = app.get<Bot>(DEFAULT_BOT_NAME);
    const webhookPath = configService.get<string>('bot.webhookPath', '/telegram/webhook');
    const webhookUrl = configService.getOrThrow<string>('bot.webhookUrl').replace(/\/+$/, '');
    const webhookSecret = configService.getOrThrow<string>('bot.webhookSecret');

    app.use(
      webhookPath,
      webhookCallback(bot, 'express', {
        secretToken: webhookSecret,
      }),
    );

    const fullWebhookUrl = `${webhookUrl}${webhookPath}`;
    await bot.api.setWebhook(fullWebhookUrl, {
      secret_token: webhookSecret,
      allowed_updates: [...ALLOWED_UPDATES],
    });
    logger.log(`Production webhook registered at ${fullWebhookUrl}`);
  } else {
    logger.log('Running in development mode (long polling)');
  }

  await app.listen(port);
  logger.log(`Application listening on port ${port} (${nodeEnv})`);
}

bootstrap();
