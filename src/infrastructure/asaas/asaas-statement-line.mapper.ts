import { z } from 'zod';
import type { AsaasStatementLine } from '@/domain/asaas/asaas-gateway.port.js';

const rawLine = z.object({
    id: z.string().min(1),
    value: z.number(),
    type: z.string(),
    date: z.string(),
    description: z.string().nullish(),
    paymentId: z.string().nullish(),
    transferId: z.string().nullish(),
});

/** Traduz a linha crua do extrato do Asaas para o formato do Kontal. */
export function mapAsaasStatementLine(raw: unknown): AsaasStatementLine {
    const line = rawLine.parse(raw);
    return {
        id: line.id,
        value: line.value,
        type: line.type,
        date: line.date,
        description: line.description ?? '',
        paymentId: line.paymentId ?? null,
        transferId: line.transferId ?? null,
    };
}
