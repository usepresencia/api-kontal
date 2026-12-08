import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import type { Cents } from '@/domain/money.js';
import type { MovementSuggestions } from './movement-suggestions.js';

export type MovementDirection = 'IN' | 'OUT';
export type BankTitleType = 'INCOME' | 'EXPENSE';

/** Tipo do título que a movimentação quita ou cria: entrada é a receber e saída é a pagar. */
export function titleTypeOf(direction: MovementDirection): BankTitleType {
    return direction === 'IN' ? 'INCOME' : 'EXPENSE';
}

export type BankProvider = 'ASAAS';
export type MovementKind = 'PAYMENT' | 'TRANSFER' | 'FEE' | 'REFUND' | 'OTHER';
export type MovementStatus =
    'RECEIVED' | 'CONCILIATED' | 'CREATED' | 'JOURNALED' | 'PENDING' | 'IGNORED';
export type PendingReason =
    | 'UNSUPPORTED_KIND'
    | 'PAYER_UNKNOWN'
    | 'NO_MATCH'
    | 'AMBIGUOUS'
    | 'PERIOD_CLOSED'
    | 'SETTLEMENT_BLOCKED'
    | 'NO_DEFAULT_PRESET'
    | 'FEE_ACCOUNT_MISSING'
    | 'TRANSFER_ACCOUNT_NEEDED'
    | 'REFUND';

/** Movimentação do banco já traduzida para o vocabulário do Kontal, igual para qualquer banco. */
export interface NormalizedMovement {
    externalId: string;
    direction: MovementDirection;
    kind: MovementKind;
    amount: Cents;
    occurredAt: Date;
    method: PaymentMethod | null;
    counterparty: { name: string | null; document: string | null };
    description: string;
    externalPaymentId: string | null;
}

/** Conexão do banco à qual a movimentação pertence. */
export interface BankConnectionRef {
    id: string;
    companyId: string;
    provider: BankProvider;
    cashAccountId: string;
    /** Conta de despesa das tarifas; null enquanto não configurada. */
    feeAccountId: string | null;
}

/** Movimentação gravada no Kontal, com o destino que o motor lhe deu. */
export interface BankMovementRecord extends NormalizedMovement {
    id: string;
    companyId: string;
    connectionId: string;
    provider: BankProvider;
    status: MovementStatus;
    pendingReason: PendingReason | null;
    titleId: string | null;
    entryId: string | null;
    /** Lançamento de transferência a que a movimentação pertence; as duas pontas partilham o mesmo. */
    journalId: string | null;
    /** Conta do outro lado da transferência, escolhida pelo dono. */
    transferAccountId: string | null;
    suggestions: MovementSuggestions | null;
    /** Quando o dono foi avisado da pendência pela última vez. */
    notifiedAt: Date | null;
    resolvedById: string | null;
    resolvedAt: Date | null;
}
