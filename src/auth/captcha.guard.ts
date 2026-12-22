import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GrammyExecutionContext } from '@grammyjs/nestjs';
import { InjectRepository } from '@nestjs/typeorm';
import { Context } from 'grammy';
import { Repository } from 'typeorm';
import { REQUIRE_CAPTCHA_KEY } from './roles.decorator';
import { ContestEntity, ParticipantEntity } from '../database/entities';
import { ContestStatus } from '../database/enums/database.enums';
import { UZ_TEXTS } from '../common/texts/uz';
import { replyOrAnswer } from '../common/utils/telegram.utils';

@Injectable()
export class CaptchaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requireCaptcha = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_CAPTCHA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requireCaptcha) {
      return true;
    }

    const grammyCtx = GrammyExecutionContext.create(context);
    const ctx = grammyCtx.getContext<Context>();
    const userId = ctx.from?.id?.toString();

    if (!userId || ctx.chat?.type !== 'private') {
      return false;
    }

    const activeContest = await this.contestRepo.findOne({
      where: { status: ContestStatus.ACTIVE },
    });

    if (!activeContest) {
      await replyOrAnswer(ctx, UZ_TEXTS.common.noActiveContest);
      return false;
    }

    const participant = await this.participantRepo.findOne({
      where: { contestId: activeContest.id, userId },
    });

    if (!participant || !participant.captchaPassed) {
      await replyOrAnswer(ctx, UZ_TEXTS.captcha.requiredFirst);
      return false;
    }

    if (participant.isBanned) {
      await replyOrAnswer(ctx, UZ_TEXTS.common.bannedUser);
      return false;
    }

    return true;
  }
}
