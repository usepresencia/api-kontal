import type { MovementStatus, PendingReason } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

/** Destino dado pelo motor a uma movimentação; `DUPLICATE` quando outra execução a pegou antes. */
export type ReconcileResult =
    { status: MovementStatus; movementId: string } | { status: 'DUPLICATE' };

/** Motivo da pendência a partir do bloqueio do razão. */
export function blockerReason(error: DomainError): PendingReason {
    return error.code === ErrorCode.PERIOD_CLOSED ? 'PERIOD_CLOSED' : 'SETTLEMENT_BLOCKED';
}
