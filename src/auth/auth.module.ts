import { Global, Module } from '@nestjs/common';
import { RolesService } from './roles.service';
import { GrammyRolesGuard } from './grammy-roles.guard';
import { CaptchaGuard } from './captcha.guard';

@Global()
@Module({
  providers: [RolesService, GrammyRolesGuard, CaptchaGuard],
  exports: [RolesService, GrammyRolesGuard, CaptchaGuard],
})
export class AuthModule {}
