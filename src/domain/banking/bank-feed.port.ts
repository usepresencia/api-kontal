import type { BankConnectionRef, BankProvider, NormalizedMovement } from './bank-movement.js';

export const BANK_FEEDS = Symbol('IBankFeed[]');

/** Porta de um banco: entrega as movimentações já normalizadas, sem regra contábil. */
export interface IBankFeed {
    readonly provider: BankProvider;
    /** Movimentações do extrato entre as duas datas, inclusive. */
    fetchMovements(
        connection: BankConnectionRef,
        since: Date,
        until: Date,
    ): Promise<NormalizedMovement[]>;
    /** Movimentação de um pagamento já recebido, ou null se ele ainda não foi pago. */
    movementFromPayment(
        connection: BankConnectionRef,
        externalPaymentId: string,
    ): Promise<NormalizedMovement | null>;
}
