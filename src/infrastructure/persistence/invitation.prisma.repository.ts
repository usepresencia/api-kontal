import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
    IInvitationRepository,
    CompanyUserRow,
} from '@/domain/invitations/invitation.repository.interface.js';
import { normalizeInvitationEmail } from '@/domain/invitations/invitation.policy.js';
import { pageOffset, type Page, type PageRequest } from '@/domain/pagination.js';
import { PrismaService } from './prisma.service.js';
const include = { company: { select: { name: true } } } as const;

@Injectable()
export class InvitationPrismaRepository implements IInvitationRepository {
    constructor(private readonly db: PrismaService) {}
    async hasPending(email: string): Promise<boolean> {
        return (
            (await this.db.companyInvitation.count({
                where: {
                    email: normalizeInvitationEmail(email),
                    status: 'PENDING',
                    expiresAt: { gt: new Date() },
                    company: { isActive: true },
                },
            })) > 0
        );
    }
    listForEmail(email: string) {
        return this.db.companyInvitation.findMany({
            where: {
                email: normalizeInvitationEmail(email),
                status: 'PENDING',
                expiresAt: { gt: new Date() },
                company: { isActive: true },
            },
            include,
            orderBy: { createdAt: 'desc' },
        });
    }
    async listCompanyUsers(
        companyId: string,
        page: PageRequest,
        search?: string,
    ): Promise<Page<CompanyUserRow>> {
        const term = `%${(search ?? '').replace(/[\\%_]/g, '\\$&')}%`;
        const rows = Prisma.sql`WITH rows AS (
            SELECT m.id, m."userId", u.name, u.email, m.role::text AS role, 'ACTIVE'::text AS status, NULL::text AS "deliveryStatus", 0 AS rank
            FROM "Membership" m JOIN "User" u ON u.id=m."userId"
            WHERE m."companyId"=${companyId} AND m."isActive"=true AND (u.name ILIKE ${term} OR u.email ILIKE ${term})
            UNION ALL
            SELECT i.id, NULL::text, COALESCE(NULLIF(i.name,''),split_part(i.email,'@',1)), i.email, i.role::text,
                CASE WHEN i.status='REVOKED' THEN 'REVOKED' WHEN i."expiresAt"<=${new Date()} THEN 'EXPIRED' ELSE 'PENDING' END,
                i."deliveryStatus"::text, 1
            FROM "CompanyInvitation" i
            WHERE i."companyId"=${companyId} AND i.status!='ACCEPTED'
                AND (COALESCE(i.name,'') ILIKE ${term} OR i.email ILIKE ${term})
                AND NOT EXISTS (SELECT 1 FROM "Membership" m JOIN "User" u ON u.id=m."userId" WHERE m."companyId"=i."companyId" AND m."isActive"=true AND lower(u.email)=lower(i.email))
        )`;
        const [items, totals] = await this.db.$transaction([
            this.db.$queryRaw<CompanyUserRow[]>(
                Prisma.sql`${rows} SELECT id,"userId",name,email,role,status,"deliveryStatus" FROM rows ORDER BY rank,name,id OFFSET ${pageOffset(page)} LIMIT ${page.pageSize}`,
            ),
            this.db.$queryRaw<{ total: number }[]>(
                Prisma.sql`${rows} SELECT count(*)::int AS total FROM rows`,
            ),
        ]);
        return { items, ...page, total: totals[0].total };
    }
    async markDelivery(
        id: string,
        lastSentAt: Date,
        deliveryStatus: 'SENT' | 'FAILED',
    ): Promise<void> {
        await this.db.companyInvitation.updateMany({
            where: { id, lastSentAt },
            data: { deliveryStatus },
        });
    }
}
