import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GrammyExecutionContext } from '@grammyjs/nestjs';
import { GrammyRolesGuard } from './grammy-roles.guard';
import { Role } from './role.enum';
import { RolesService } from './roles.service';

describe('GrammyRolesGuard', () => {
  let guard: GrammyRolesGuard;
  let reflector: jest.Mocked<Reflector>;
  let rolesService: jest.Mocked<RolesService>;

  const createMockCtx = (userId: number, isCallback = false) => {
    const reply = jest.fn().mockResolvedValue({});
    const answerCallbackQuery = jest.fn().mockResolvedValue({});
    const tgCtx = {
      from: { id: userId },
      chat: { type: 'private' },
      callbackQuery: isCallback ? { data: 'test' } : undefined,
      reply,
      answerCallbackQuery,
    };

    jest
      .spyOn(GrammyExecutionContext, 'create')
      .mockReturnValue({ getContext: () => tgCtx } as unknown as GrammyExecutionContext);

    const execCtx = {
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
    } as unknown as ExecutionContext;

    return { execCtx, reply, answerCallbackQuery };
  };

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>;

    rolesService = {
      getUserRole: jest.fn(),
    } as unknown as jest.Mocked<RolesService>;

    guard = new GrammyRolesGuard(reflector, rolesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should allow access when no @Roles metadata is present', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const { execCtx } = createMockCtx(10);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
  });

  it('should deny regular user on @Roles(Role.ADMIN) callback and show alert', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    rolesService.getUserRole.mockResolvedValue(Role.USER);
    const { execCtx, answerCallbackQuery } = createMockCtx(10, true);

    await expect(guard.canActivate(execCtx)).resolves.toBe(false);
    expect(answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ show_alert: true }),
    );
  });

  it('should allow ADMIN and SUPER_ADMIN on @Roles(Role.ADMIN)', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    const { execCtx } = createMockCtx(20);

    rolesService.getUserRole.mockResolvedValueOnce(Role.ADMIN);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);

    rolesService.getUserRole.mockResolvedValueOnce(Role.SUPER_ADMIN);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
  });

  it('should deny ADMIN on @Roles(Role.SUPER_ADMIN) and allow SUPER_ADMIN', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.SUPER_ADMIN]);
    const { execCtx, reply } = createMockCtx(30, false);

    rolesService.getUserRole.mockResolvedValueOnce(Role.ADMIN);
    await expect(guard.canActivate(execCtx)).resolves.toBe(false);
    expect(reply).toHaveBeenCalled();

    rolesService.getUserRole.mockResolvedValueOnce(Role.SUPER_ADMIN);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
  });
});
