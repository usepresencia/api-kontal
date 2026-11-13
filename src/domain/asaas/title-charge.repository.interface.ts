import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import type { AsaasMethod } from './asaas-gateway.port.js';

export const TITLE_CHARGE_REPOSITORY = Symbol('ITitleChargeRepository');

export type ChargeStatus = 'PENDING' | 'CONFIRMED' | 'RECEIVED' | 'OVERDUE' | 'CANCELLED';

export interface TitleChargeRecord {
    id: string;
    companyId: string;
    titleId: string;
    integrationId: string;
    asaasPaymentId: string;
    asaasCustomerId: string;
    publicToken: string;
    methods: AsaasMethod[];
    billingType: AsaasMethod | null;
    status: ChargeStatus;
    /** Valor cobrado, em reais. */
    amount: number;
    invoiceUrl: string;
    outdated: boolean;
    lastError: string | null;
    settledEntryId: string | null;
    paidMethod: PaymentMethod | null;
    updatedAt: Date;
}

export type NewTitleCharge = Omit<
    TitleChargeRecord,
    'id' | 'outdated' | 'lastError' | 'settledEntryId' | 'paidMethod' | 'updatedAt'
>;

export type TitleChargePatch = Partial<
    Omit<TitleChargeRecord, 'id' | 'companyId' | 'titleId' | 'updatedAt'>
>;

export interface ITitleChargeRepository {
    findById(id: string): Promise<TitleChargeRecord | null>;
    findByTitle(companyId: string, titleId: string): Promise<TitleChargeRecord | null>;
    findByToken(publicToken: string): Promise<TitleChargeRecord | null>;
    findByPayment(integrationId: string, asaasPaymentId: string): Promise<TitleChargeRecord | null>;
    /**
     * Cobranças abertas e sem pendência, criadas antes do limite, para conferir no Asaas; páginas
     * em ordem estável, a seguinte começa depois de `afterId`.
     */
    listOpen(
        integrationId: string,
        createdBefore: Date,
        limit: number,
        afterId?: string,
    ): Promise<TitleChargeRecord[]>;
    /**
     * Cliente do Asaas já criado para a contraparte desde `since` (a última conexão), para não
     * duplicá-lo a cada cobrança sem reaproveitar um cliente de outra conta ou chave.
     */
    customerIdForParty(integrationId: string, partyId: string, since: Date): Promise<string | null>;
    create(charge: NewTitleCharge): Promise<TitleChargeRecord>;
    update(id: string, patch: TitleChargePatch): Promise<TitleChargeRecord>;
    /**
     * Troca `settledEntryId` só se ainda for o valor esperado (compare-and-swap).
     * Devolve `false` quando outro processo chegou antes.
     */
    claimSettlement(
        chargeId: string,
        expected: string | null,
        entryId: string | null,
    ): Promise<boolean>;
}
