import { z } from 'zod';
import type { AsaasTransferRecipient } from '@/domain/asaas/asaas-gateway.port.js';

const rawTransfer = z.object({
    operationType: z.string().nullish(),
    bankAccount: z
        .object({
            ownerName: z.string().nullish(),
            cpfCnpj: z.string().nullish(),
        })
        .nullish(),
});

/** Traduz o favorecido da transferência; documento mascarado (com `*`) ou vazio vira `null`. */
export function mapAsaasTransferRecipient(raw: unknown): AsaasTransferRecipient {
    const transfer = rawTransfer.parse(raw);
    const masked = transfer.bankAccount?.cpfCnpj?.includes('*') ?? false;
    const document = masked ? '' : (transfer.bankAccount?.cpfCnpj?.replace(/\D/g, '') ?? '');
    return {
        name: transfer.bankAccount?.ownerName ?? null,
        document: document || null,
        operationType: transfer.operationType ?? null,
    };
}
