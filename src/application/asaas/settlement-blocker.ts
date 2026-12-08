import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasSettlement } from '@/domain/asaas/asaas-settlement.js';
import type { PendingReason } from '@/domain/asaas/pending-settlement.repository.interface.js';
import type { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { fromReais } from '@/domain/money.js';

/** Motivo que impede a baixa automática de um pagamento. */
export interface Blocker {
    reason: PendingReason;
    role: string | null;
    message: string;
}

/** Converte o erro do lançamento no motivo da pendência. */
export function blockerOf(error: DomainError, settlement: AsaasSettlement): Blocker {
    if (error.code === ErrorCode.PERIOD_CLOSED)
        return {
            reason: 'PERIOD_CLOSED',
            role: null,
            message: 'A data do pagamento cai em um período contábil fechado.',
        };
    if (error.code === ErrorCode.TITLE_NOT_OPEN)
        return {
            reason: 'TITLE_NOT_OPEN',
            role: null,
            message: 'O título já estava baixado quando o pagamento chegou.',
        };
    if (error.code === ErrorCode.SETTLEMENT_NOT_POSTABLE)
        return {
            reason: 'MISSING_ROLE',
            role: settlement.discount > 0 ? 'discountGranted' : 'interestIncome',
            message: 'Falta uma conta no histórico padrão do título para lançar a baixa.',
        };
    return { reason: 'OTHER', role: null, message: error.message.slice(0, 200) };
}

/** Valores do que o Asaas informou, para registrar a pendência quando o pagamento veio incompleto. */
export function incompleteSettlement(payment: AsaasPayment): AsaasSettlement {
    return {
        principal: fromReais(payment.originalValue),
        interest: fromReais(payment.interestValue),
        fine: fromReais(payment.fineValue),
        discount: fromReais(payment.discountValue),
        paidAt: new Date(),
        method: 'PIX',
    };
}
