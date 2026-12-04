import { Inject, Injectable } from '@nestjs/common';
import type { PlatformRole } from '@/domain/auth/platform-role.js';
import { PlatformAccessEntity } from '@/domain/entities/platform-access.entity.js';
import type { IPlatformAccessRepository } from '@/domain/repositories/platform-access.repository.interface.js';
import { platformRoleClaimSchema } from '@/infrastructure/auth/platform-role-claim.schema.js';
import { PLATFORM_ACCESS_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

@Injectable()
export class PlatformRoleResolver {
    constructor(
        @Inject(PLATFORM_ACCESS_REPOSITORY)
        private readonly platformAccess: IPlatformAccessRepository,
    ) {}

    /** Devolve o papel da claim e alinha o acesso gravado a ele: cria, troca o papel ou remove. */
    async resolve(userId: string, claim: unknown): Promise<PlatformRole | null> {
        const parsed = platformRoleClaimSchema.safeParse(claim);
        const role = parsed.success ? parsed.data : null;
        const existing = await this.platformAccess.findByUserId(userId);
        if (role === null) {
            if (existing) await this.platformAccess.deleteByUserId(userId);
            return null;
        }
        if (existing?.role !== role) {
            await this.platformAccess.save(PlatformAccessEntity.create({ userId, role }));
        }
        return role;
    }
}
