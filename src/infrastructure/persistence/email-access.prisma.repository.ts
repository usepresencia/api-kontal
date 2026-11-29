import { Injectable } from '@nestjs/common';
import type {
    EmailAccessGrant,
    IEmailAccessRepository,
} from '@/domain/auth/email-access.repository.interface.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class EmailAccessPrismaRepository implements IEmailAccessRepository {
    constructor(private readonly db: PrismaService) {}

    async create(grant: EmailAccessGrant): Promise<void> {
        await this.db.emailAccessGrant.create({ data: grant });
    }

    consume(tokenHash: string, now: Date) {
        return this.db.$transaction(async tx => {
            const claimed = await tx.emailAccessGrant.updateMany({
                where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
                data: { usedAt: now },
            });
            if (!claimed.count) return null;
            const grant = await tx.emailAccessGrant.findUniqueOrThrow({ where: { tokenHash } });
            const company = await tx.company.findFirst({
                where: { id: grant.companyId, isActive: true },
                select: { id: true },
            });
            const user = await tx.user.findFirst({
                where: {
                    id: grant.userId,
                    email: grant.email,
                    OR: [
                        { memberships: { some: { companyId: grant.companyId, isActive: true } } },
                        {
                            platformAccess: {
                                role: { in: ['INTERNAL_ADMIN', 'INTERNAL_BILLING'] },
                            },
                        },
                    ],
                },
                select: { firebaseUid: true, email: true },
            });
            return user && company
                ? { ...user, companyId: grant.companyId, path: grant.path }
                : null;
        });
    }
}
