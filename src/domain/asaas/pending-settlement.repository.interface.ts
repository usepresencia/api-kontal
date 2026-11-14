import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import type { Cents } from '@/domain/money.js';

export const PENDING_SETTLEMENT_REPOSITORY = Symbol('IPendingSettlementRepository');

export type PendingReason = 'MISSING_ROLE' | 'PERIOD_CLOSED' | 'TITLE_NOT_OPEN' | 'OTHER';
export type PendingStatus = 'OPEN' | 'RESOLVED';

/** Dados do pagamento que ficaram sem baixa, para reprocessar depois. */
export interface PendingPayload {
    principal: Cents;
    interest: Cents;
    fine: Cents;
    discount: Cents;
    paidAt: string;
    method: PaymentMethod;
    /** Motivo em texto simples para mostrar ao dono. */
    message: string;
}

export interface PendingSettlementRecord {
    id: string;
    companyId: string;
    chargeId: string;
    titleId: string;
    reason: PendingReason;
    missingRole: string | null;
    status: PendingStatus;
    payload: PendingPayload;
    lastNotifiedAt: Date | null;
    createdAt: Date;
}

export interface NewPendingSettlement {
    companyId: string;
    chargeId: string;
    titleId: string;
    reason: PendingReason;
    missingRole: string | null;
    payload: PendingPayload;
}

export interface IPendingSettlementRepository {
    /** Abre a pendência da cobrança ou atualiza a aberta; `created` diz se é nova. */
    openOrUpdate(
        input: NewPendingSettlement,
    ): Promise<{ record: PendingSettlementRecord; created: boolean }>;
    findById(companyId: string, id: string): Promise<PendingSettlementRecord | null>;
    listOpen(companyId: string): Promise<PendingSettlementRecord[]>;
    /** Pendências abertas nunca avisadas ou avisadas antes do limite. */
    listDueForReminder(notifiedBefore: Date): Promise<PendingSettlementRecord[]>;
    markNotified(id: string, at: Date): Promise<void>;
    /** Fecha uma pendência por decisão do dono, registrando quem fechou. */
    resolveById(id: string, resolvedById: string): Promise<void>;
    /** Fecha as pendências abertas da cobrança depois que ela foi baixada. */
    resolveByCharge(chargeId: string, resolvedById: string | null): Promise<void>;
}
