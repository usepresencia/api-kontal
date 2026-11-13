import { z } from 'zod';
import type {
    AsaasBillingType,
    AsaasPayment,
    AsaasPaymentStatus,
} from '@/domain/asaas/asaas-gateway.port.js';

/*
 * Confirmado na documentação do Asaas (API v3): a cobrança expõe `value`, `originalValue` (só quando
 * paga com encargos) e `interestValue` (juros e multa somados). Não há campo de desconto pago nem de
 * multa separada, então `fineValue` e `discountValue` ficam em zero.
 */
const rawPayment = z.object({
    id: z.string().min(1),
    customer: z.string().min(1),
    status: z.string(),
    billingType: z.string(),
    value: z.number(),
    originalValue: z.number().nullish(),
    interestValue: z.number().nullish(),
    dueDate: z.string(),
    paymentDate: z.string().nullish(),
    /** Dia em que o cliente pagou, antes da liquidação (boleto e cartão). */
    clientPaymentDate: z.string().nullish(),
    /** Dia da confirmação, quando o Asaas a informa. */
    confirmedDate: z.string().nullish(),
    invoiceUrl: z.string(),
    externalReference: z.string().nullish(),
});

const STATUSES: ReadonlySet<string> = new Set([
    'PENDING',
    'CONFIRMED',
    'RECEIVED',
    'OVERDUE',
    'REFUNDED',
]);
const BILLING_TYPES: ReadonlySet<string> = new Set(['PIX', 'BOLETO', 'CREDIT_CARD']);

/** Traduz a cobrança crua do Asaas para o formato do Kontal. */
export function mapAsaasPayment(raw: unknown): AsaasPayment {
    const payment = rawPayment.parse(raw);
    return {
        id: payment.id,
        customerId: payment.customer,
        status: (STATUSES.has(payment.status) ? payment.status : 'OTHER') as AsaasPaymentStatus,
        billingType: (BILLING_TYPES.has(payment.billingType)
            ? payment.billingType
            : 'UNDEFINED') as AsaasBillingType,
        originalValue: payment.originalValue ?? payment.value,
        value: payment.value,
        interestValue: payment.interestValue ?? 0,
        fineValue: 0,
        discountValue: 0,
        dueDate: payment.dueDate,
        paymentDate:
            payment.paymentDate ?? payment.clientPaymentDate ?? payment.confirmedDate ?? null,
        invoiceUrl: payment.invoiceUrl,
        externalReference: payment.externalReference ?? null,
    };
}
