import type { CreateEntryInput } from '@/application/ledger/entries/create-entry.service.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';

/** Quem decidiu a baixa: o motor lendo o extrato ou o dono manualmente. */
export type SettlementOrigin = 'statement' | 'manual';

const DESCRIPTIONS = {
    statement: {
        IN: 'Recebimento conciliado pelo extrato',
        OUT: 'Pagamento conciliado pelo extrato',
    },
    manual: { IN: 'Recebimento conciliado manualmente', OUT: 'Pagamento conciliado manualmente' },
} as const;

/** Baixa do título pelo valor total da movimentação, saindo do caixa da conexão. */
export function bankSettlementInput(
    connection: BankConnectionRef,
    record: BankMovementRecord,
    method: PaymentMethod,
    entryId: string,
    origin: SettlementOrigin,
): CreateEntryInput {
    return {
        billingAccountId: connection.cashAccountId,
        principal: record.amount,
        paidAt: record.occurredAt,
        paymentMethod: method,
        description: DESCRIPTIONS[origin][record.direction],
        source: 'ASAAS',
        entryId,
    };
}
