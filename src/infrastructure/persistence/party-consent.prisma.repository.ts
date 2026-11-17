import { Injectable } from '@nestjs/common';
import type {
    IPartyConsentRepository,
    PartyConsentChange,
    PartyConsentRecord,
    PartyRequestContext,
    PartySummary,
} from '@/domain/consent/party-consent.repository.interface.js';
import type { ConsentChannel } from '@/domain/consent/party-consent.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class PartyConsentPrismaRepository implements IPartyConsentRepository {
    constructor(private readonly db: PrismaService) {}

    get(partyId: string, channel: ConsentChannel): Promise<PartyConsentRecord | null> {
        return this.db.partyConsent.findUnique({
            where: { partyId_channel: { partyId, channel } },
            select: {
                channel: true,
                status: true,
                source: true,
                changedAt: true,
                actorUserId: true,
            },
        });
    }

    async set(change: PartyConsentChange): Promise<void> {
        const data = {
            status: change.status,
            source: change.source,
            actorUserId: change.actorUserId ?? null,
            changedAt: new Date(),
        };
        await this.db.partyConsent.upsert({
            where: { partyId_channel: { partyId: change.partyId, channel: change.channel } },
            create: { partyId: change.partyId, channel: change.channel, ...data },
            update: data,
        });
    }

    party(partyId: string): Promise<PartySummary | null> {
        return this.db.party.findUnique({
            where: { id: partyId },
            select: { id: true, companyId: true, name: true },
        });
    }

    async requestContext(companyId: string, partyId: string): Promise<PartyRequestContext | null> {
        const party = await this.db.party.findFirst({
            where: { id: partyId, companyId },
            select: {
                name: true,
                phone: true,
                kind: true,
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
        if (!party) return null;
        const owner = party.company.memberships[0]?.user.name ?? '';
        return {
            partyName: party.name,
            phone: party.phone,
            kind: party.kind,
            ownerFirstName: owner.trim().split(/\s+/)[0] ?? '',
            companyName: party.company.name,
        };
    }

    async partiesByPhone(
        companyId: string,
        phone: string,
    ): Promise<{ id: string; name: string; companyName: string }[]> {
        const rows = await this.db.party.findMany({
            where: { companyId, phone: { not: '' } },
            select: { id: true, name: true, phone: true, company: { select: { name: true } } },
        });
        return rows
            .filter(row => normalizeWhatsAppPhone(row.phone) === phone)
            .map(row => ({ id: row.id, name: row.name, companyName: row.company.name }));
    }

    requestsSince(partyId: string, since: Date): Promise<number> {
        return this.db.partyConsentRequest.count({
            where: { partyId, createdAt: { gte: since } },
        });
    }

    async recordRequest(partyId: string): Promise<void> {
        await this.db.partyConsentRequest.create({ data: { partyId } });
    }
    async enqueueRequest(companyId: string, partyId: string): Promise<void> {
        await this.db.notificationDelivery.create({
            data: {
                companyId,
                partyId,
                eventId: `consent:${partyId}:${Date.now()}`,
                type: 'CONSENT_REQUEST',
                channel: 'WHATSAPP',
                title: 'Pedido de consentimento',
                description: 'Pedido para enviar avisos por WhatsApp.',
            },
        });
    }
}
