import type { MovementSuggestions } from './movement-suggestions.js';
import type { Cents } from '@/domain/money.js';
import type {
    BankConnectionRef,
    BankMovementRecord,
    MovementDirection,
    MovementKind,
    MovementStatus,
    NormalizedMovement,
    PendingReason,
} from './bank-movement.js';

export const BANK_MOVEMENT_REPOSITORY = Symbol('IBankMovementRepository');

export interface MovementResolution {
    status: MovementStatus;
    /** Omitido mantém o valor; null o apaga. */
    titleId?: string | null;
    entryId?: string | null;
    journalId?: string | null;
    transferAccountId?: string | null;
    pendingReason?: PendingReason | null;
    suggestions?: MovementSuggestions | null;
    /** Quem decidiu; grava também o momento da decisão. */
    resolvedById?: string | null;
}

/** Filtro das pontas de transferência: sentido, valor exato e janela de datas. */
export interface TransferCandidateQuery {
    direction: MovementDirection;
    amount: Cents;
    from: Date;
    to: Date;
}

/** Filtro das pontas já resolvidas: o mesmo das abertas e a conta escolhida pelo dono. */
export interface ResolvedTransferCandidateQuery extends TransferCandidateQuery {
    transferAccountId: string;
}

export interface IBankMovementRepository {
    /** Grava a movimentação como recebida; devolve null quando a conexão já a tem. */
    record(
        connection: BankConnectionRef,
        movement: NormalizedMovement,
    ): Promise<BankMovementRecord | null>;
    /** Acha a movimentação ligada a um pagamento do banco. */
    findByPayment(
        connectionId: string,
        externalPaymentId: string,
    ): Promise<BankMovementRecord | null>;
    /** Acha a movimentação da empresa. */
    findById(companyId: string, id: string): Promise<BankMovementRecord | null>;
    /** Movimentações da empresa no status, as mais recentes primeiro. */
    listByStatus(companyId: string, status: MovementStatus): Promise<BankMovementRecord[]>;
    /** Movimentações `PENDING` da conexão do tipo, as mais antigas primeiro. */
    listPendingByKind(connectionId: string, kind: MovementKind): Promise<BankMovementRecord[]>;
    /**
     * Pontas de transferência pendentes de escolha de conta (`TRANSFER_ACCOUNT_NEEDED`) de outras
     * conexões da empresa, no sentido, valor exato e janela de datas pedidos.
     */
    listOpenTransferCandidates(
        companyId: string,
        excludeConnectionId: string,
        query: TransferCandidateQuery,
    ): Promise<BankMovementRecord[]>;
    /**
     * Pontas de transferência já resolvidas (`JOURNALED`) de outras conexões da empresa, no sentido,
     * valor exato e janela pedidos, cuja conta escolhida é `transferAccountId` e cujo lançamento
     * ainda não pertence a outra movimentação.
     */
    listResolvedTransferCandidates(
        companyId: string,
        excludeConnectionId: string,
        query: ResolvedTransferCandidateQuery,
    ): Promise<BankMovementRecord[]>;
    /** Pendências de empresas ativas nunca avisadas ou avisadas antes do limite. */
    listDueForReminder(before: Date): Promise<BankMovementRecord[]>;
    markNotified(id: string, at: Date): Promise<void>;
    /** Dá destino à movimentação só se o status atual for o esperado; devolve se trocou. */
    resolve(id: string, from: MovementStatus, patch: MovementResolution): Promise<boolean>;
}
