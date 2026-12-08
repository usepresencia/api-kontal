import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import { fromReais, type Cents } from '@/domain/money.js';
import type { AsaasPayment } from './asaas-gateway.port.js';

export interface AsaasSettlement {
    principal: Cents;
    interest: Cents;
    fine: Cents;
    discount: Cents;
    paidAt: Date;
    method: PaymentMethod;
}

const METHODS: Record<string, PaymentMethod> = {
    PIX: 'PIX',
    BOLETO: 'BOLETO',
    CREDIT_CARD: 'CREDIT',
};

/**
 * Decompõe um pagamento do Asaas em principal, encargos e desconto.
 * @throws Error se o pagamento não tem data ou meio definido
 */
export function toSettlement(payment: AsaasPayment): AsaasSettlement {
    if (!payment.paymentDate) throw new Error('Pagamento do Asaas sem data de pagamento.');
    const method = METHODS[payment.billingType];
    if (!method) throw new Error('Pagamento do Asaas sem meio de pagamento definido.');
    return {
        principal: fromReais(payment.originalValue),
        interest: fromReais(payment.interestValue),
        fine: fromReais(payment.fineValue),
        discount: fromReais(payment.discountValue),
        paidAt: new Date(`${payment.paymentDate}T00:00:00.000Z`),
        method,
    };
}
