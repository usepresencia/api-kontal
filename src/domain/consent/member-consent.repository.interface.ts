import type { ConsentSource, ConsentStatus } from './party-consent.js';

/** Dados para montar o pedido de consentimento do membro. */
export interface MemberRequestContext {
    name: string;
    phone: string | null;
    ownerFirstName: string;
    companyName: string;
}

export interface IMemberConsentRepository {
    /** Estado do consentimento do membro na empresa; `null` se nunca houve registro. */
    get(companyId: string, userId: string): Promise<ConsentStatus | null>;
    set(
        companyId: string,
        userId: string,
        status: ConsentStatus,
        source: ConsentSource,
    ): Promise<void>;
    /** Dados do pedido; `null` se o usuário não é membro ativo da empresa. */
    requestContext(companyId: string, userId: string): Promise<MemberRequestContext | null>;
    /** Membros ativos da empresa cujo telefone, normalizado, é o informado. */
    membersByPhone(
        companyId: string,
        phone: string,
    ): Promise<{ userId: string; name: string; companyName: string }[]>;
    /** Cria a entrega do pedido de consentimento do membro por WhatsApp. */
    enqueueRequest(companyId: string, userId: string): Promise<void>;
    /** Empresas em que o usuário é membro ativo. */
    companiesOf(userId: string): Promise<string[]>;
}

export const MEMBER_CONSENT_REPOSITORY = Symbol('IMemberConsentRepository');
