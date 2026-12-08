import type { AsaasStatementLine } from '@/domain/asaas/asaas-gateway.port.js';
import type { MovementKind, NormalizedMovement } from '@/domain/banking/bank-movement.js';
import { parseMoney } from '@/domain/money.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';

/*
 * Tipos vistos na sandbox: PAYMENT_RECEIVED, PAYMENT_FEE e TRANSFER (saída por PIX ou conta, com
 * valor negativo). Na conta real também vieram as tarifas INVOICE_FEE, PAYMENT_MESSAGING_NOTIFICATION_FEE
 * e INSTANT_TEXT_MESSAGE_FEE e o desconto PROMOTIONAL_CODE_CREDIT, que devolve o valor de uma tarifa.
 * PIX_TRANSACTION_DEBIT, BILL_PAYMENT, tarifas de transferência e estornos seguem a documentação e
 * ainda não foram vistos; qualquer outro tipo vira OTHER e cai em pendência.
 */
function kindOf(type: string, outgoing: boolean): MovementKind {
    if (type === 'PAYMENT_RECEIVED') return 'PAYMENT';
    if (type.endsWith('_FEE') || type === 'PROMOTIONAL_CODE_CREDIT') return 'FEE';
    if (type === 'PIX_TRANSACTION_DEBIT' || type === 'BILL_PAYMENT') return 'PAYMENT';
    if (type === 'TRANSFER') return outgoing ? 'PAYMENT' : 'TRANSFER';
    if (type.includes('REFUND')) return 'REFUND';
    return 'OTHER';
}

/**
 * Id da movimentação. O recebimento de uma cobrança usa o id do pagamento, o mesmo que o webhook
 * produz, para que extrato e webhook caiam na mesma chave única.
 */
function externalIdOf(line: AsaasStatementLine, kind: MovementKind) {
    return kind === 'PAYMENT' && line.paymentId ? `${line.paymentId}:received` : line.id;
}

/** Traduz uma linha do extrato do Asaas para a movimentação normalizada. */
export function mapStatementLine(
    line: AsaasStatementLine,
    payer?: { name: string | null; document: string | null },
    method?: PaymentMethod | null,
): NormalizedMovement {
    const outgoing = line.value < 0;
    const kind = kindOf(line.type, outgoing);
    return {
        externalId: externalIdOf(line, kind),
        direction: outgoing ? 'OUT' : 'IN',
        kind,
        amount: parseMoney(Math.abs(line.value).toFixed(2)),
        occurredAt: new Date(`${line.date}T00:00:00Z`),
        method: method ?? null,
        counterparty: { name: payer?.name ?? null, document: payer?.document ?? null },
        description: line.description,
        externalPaymentId: line.paymentId,
    };
}
