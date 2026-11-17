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

export interface PartyRequestContext {
    partyName: string;
    phone: string;
    kind: 'CLIENT' | 'SUPPLIER' | 'BOTH';
    ownerFirstName: string;
    companyName: string;
}

export interface IPartyConsentRepository {
    get(partyId: string, channel: ConsentChannel): Promise<PartyConsentRecord | null>;
    set(change: PartyConsentChange): Promise<void>;
    party(partyId: string): Promise<PartySummary | null>;
    /** Dados para montar o pedido de consentimento; `null` se a contraparte não é da empresa. */
    requestContext(companyId: string, partyId: string): Promise<PartyRequestContext | null>;
    /** Contrapartes da empresa cujo telefone, normalizado, é o informado (pode haver mais de uma). */
    partiesByPhone(
        companyId: string,
        phone: string,
    ): Promise<{ id: string; name: string; companyName: string }[]>;
    requestsSince(partyId: string, since: Date): Promise<number>;
    recordRequest(partyId: string): Promise<void>;
    /** Cria a entrega do pedido de consentimento por WhatsApp, para a fila enviar. */
    enqueueRequest(companyId: string, partyId: string): Promise<void>;
}

export const PARTY_CONSENT_REPOSITORY = Symbol('IPartyConsentRepository');
