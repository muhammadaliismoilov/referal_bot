import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminEntity } from '../database/entities';
import { Role } from './role.enum';

@Injectable()
export class RolesService {
  private readonly superAdminIds: Set<string>;

  constructor(
    configService: ConfigService,
    @InjectRepository(AdminEntity)
    private readonly adminRepo: Repository<AdminEntity>,
  ) {
    const ids = configService.get<string[]>('superAdminIds', []);
    this.superAdminIds = new Set(ids);
  }

  isSuperAdmin(userId: string): boolean {
    return this.superAdminIds.has(userId);
  }

  async isAdmin(userId: string): Promise<boolean> {
    const role = await this.getUserRole(userId);
    return role === Role.ADMIN || role === Role.SUPER_ADMIN;
  }

  async getUserRole(userId: string): Promise<Role> {
    if (this.isSuperAdmin(userId)) {
      return Role.SUPER_ADMIN;
    }
    const count = await this.adminRepo.count({ where: { userId } });
    return count > 0 ? Role.ADMIN : Role.USER;
  }

  async getAllAdminIds(): Promise<string[]> {
    const dbAdmins = await this.adminRepo.find({ select: ['userId'] });
    const all = new Set<string>(this.superAdminIds);
    for (const a of dbAdmins) {
      all.add(a.userId);
    }
    return Array.from(all);
  }
}
