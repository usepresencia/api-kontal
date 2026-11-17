import { Injectable } from '@nestjs/common';
import type {
    IMemberConsentRepository,
    MemberRequestContext,
} from '@/domain/consent/member-consent.repository.interface.js';
import type { ConsentSource, ConsentStatus } from '@/domain/consent/party-consent.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class MemberConsentPrismaRepository implements IMemberConsentRepository {
    constructor(private readonly db: PrismaService) {}

    async get(companyId: string, userId: string): Promise<ConsentStatus | null> {
        const row = await this.db.memberConsent.findUnique({
            where: { companyId_userId: { companyId, userId } },
            select: { status: true },
        });
        return row?.status ?? null;
    }

    async set(companyId: string, userId: string, status: ConsentStatus, source: ConsentSource) {
        await this.db.memberConsent.upsert({
            where: { companyId_userId: { companyId, userId } },
            create: { companyId, userId, status, source },
            update: { status, source, changedAt: new Date() },
        });
    }

    async requestContext(companyId: string, userId: string): Promise<MemberRequestContext | null> {
        const membership = await this.db.membership.findFirst({
            where: { companyId, userId, isActive: true, company: { isActive: true } },
            select: {
                user: { select: { name: true, phone: true } },
                company: {
                    select: {
                        name: true,
                        memberships: {
                            where: { role: 'OWNER', isActive: true },
                            orderBy: { joinedAt: 'asc' },
                            take: 1,
                            select: { user: { select: { name: true } } },
                        },
                    },
                },
            },
        });
        if (!membership) return null;
        const owner = membership.company.memberships[0]?.user.name ?? '';
        return {
            name: membership.user.name,
            phone: membership.user.phone,
            ownerFirstName: owner.trim().split(/\s+/)[0] ?? '',
            companyName: membership.company.name,
        };
    }

    async membersByPhone(companyId: string, phone: string) {
        const rows = await this.db.membership.findMany({
            where: { companyId, isActive: true, user: { phone: { not: null } } },
            select: {
                userId: true,
                user: { select: { name: true, phone: true } },
                company: { select: { name: true } },
            },
        });
        return rows
            .filter(row => normalizeWhatsAppPhone(row.user.phone) === phone)
            .map(row => ({
                userId: row.userId,
                name: row.user.name,
                companyName: row.company.name,
            }));
    }

    async enqueueRequest(companyId: string, userId: string): Promise<void> {
        await this.db.notificationDelivery.create({
            data: {
                companyId,
                userId,
                eventId: `consent:${userId}:${companyId}:${Date.now()}`,
                type: 'CONSENT_REQUEST',
                channel: 'WHATSAPP',
                title: 'Pedido de consentimento',
                description: 'Pedido para enviar avisos por WhatsApp.',
            },
        });
    }

    async companiesOf(userId: string): Promise<string[]> {
        const rows = await this.db.membership.findMany({
            where: { userId, isActive: true, company: { isActive: true } },
            select: { companyId: true },
        });
        return rows.map(row => row.companyId);
    }
}
