import type {
    BankConnectionRef,
    BankMovementRecord,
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
    pendingReason?: PendingReason | null;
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
    /** Dá destino à movimentação só se o status atual for o esperado; devolve se trocou. */
    resolve(id: string, from: MovementStatus, patch: MovementResolution): Promise<boolean>;
}
