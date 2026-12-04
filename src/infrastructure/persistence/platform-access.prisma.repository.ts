import { Injectable } from '@nestjs/common';
import { PlatformAccessEntity } from '@/domain/entities/platform-access.entity.js';
import type { IPlatformAccessRepository } from '@/domain/repositories/platform-access.repository.interface.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

@Injectable()
export class PlatformAccessPrismaRepository implements IPlatformAccessRepository {
    constructor(private readonly prisma: PrismaService) {}

    async findByUserId(userId: string): Promise<PlatformAccessEntity | null> {
        const row = await this.prisma.platformAccess.findUnique({ where: { userId } });
        return row ? PlatformAccessEntity.fromPersistence(row) : null;
    }

    async save(access: PlatformAccessEntity): Promise<void> {
        await this.prisma.platformAccess.upsert({
            where: { userId: access.userId },
            create: { userId: access.userId, role: access.role },
            update: { role: access.role },
        });
    }

    async deleteByUserId(userId: string): Promise<void> {
        await this.prisma.platformAccess.deleteMany({ where: { userId } });
    }
}
