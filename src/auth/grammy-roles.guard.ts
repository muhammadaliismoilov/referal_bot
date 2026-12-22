import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GrammyExecutionContext } from '@grammyjs/nestjs';
import { Context } from 'grammy';
import { ROLES_KEY } from './roles.decorator';
import { Role } from './role.enum';
import { RolesService } from './roles.service';
import { UZ_TEXTS } from '../common/texts/uz';
import { replyOrAnswer } from '../common/utils/telegram.utils';

@Injectable()
export class GrammyRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rolesService: RolesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const grammyCtx = GrammyExecutionContext.create(context);
    const ctx = grammyCtx.getContext<Context>();
    const userId = ctx.from?.id?.toString();

    if (!userId) {
      return false;
    }

    const userRole = await this.rolesService.getUserRole(userId);

    const hasRole = requiredRoles.some((role) => {
      if (role === Role.USER) return true;
      if (role === Role.ADMIN) {
        return userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN;
      }
      if (role === Role.SUPER_ADMIN) {
        return userRole === Role.SUPER_ADMIN;
      }
      return false;
    });

    if (!hasRole) {
      await replyOrAnswer(ctx, UZ_TEXTS.common.accessDenied);
      return false;
    }

    return true;
  }
}
