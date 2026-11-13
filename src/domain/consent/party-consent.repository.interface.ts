import type { ConsentChannel, ConsentSource, ConsentStatus } from './party-consent.js';

export interface PartyConsentRecord {
    channel: ConsentChannel;
    status: ConsentStatus;
    source: ConsentSource;
    changedAt: Date;
    actorUserId: string | null;
}

export interface PartyConsentChange {
    partyId: string;
    channel: ConsentChannel;
    status: ConsentStatus;
    source: ConsentSource;
    actorUserId?: string;
}

export interface PartySummary {
    id: string;
    companyId: string;
    name: string;
}

export interface IPartyConsentRepository {
    get(partyId: string, channel: ConsentChannel): Promise<PartyConsentRecord | null>;
    set(change: PartyConsentChange): Promise<void>;
    party(partyId: string): Promise<PartySummary | null>;
}

export const PARTY_CONSENT_REPOSITORY = Symbol('IPartyConsentRepository');
