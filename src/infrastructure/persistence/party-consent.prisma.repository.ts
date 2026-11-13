import { Injectable } from '@nestjs/common';
import type {
    IPartyConsentRepository,
    PartyConsentChange,
    PartyConsentRecord,
    PartySummary,
} from '@/domain/consent/party-consent.repository.interface.js';
import type { ConsentChannel } from '@/domain/consent/party-consent.js';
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
}
