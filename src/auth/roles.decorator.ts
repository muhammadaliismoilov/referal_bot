import { SetMetadata } from '@nestjs/common';
import { Role } from './role.enum';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const REQUIRE_CAPTCHA_KEY = 'require_captcha';
export const RequireCaptcha = () => SetMetadata(REQUIRE_CAPTCHA_KEY, true);
