import type { AsaasPayment } from './asaas-gateway.port.js';

/** O pagamento já pode virar baixa: recebido, ou confirmado quando é cartão de crédito. */
export function isPaid(payment: AsaasPayment): boolean {
    return (
        payment.status === 'RECEIVED' ||
        (payment.status === 'CONFIRMED' && payment.billingType === 'CREDIT_CARD')
    );
}
