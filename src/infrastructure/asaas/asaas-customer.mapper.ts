import { z } from 'zod';
import type { AsaasCustomer } from '@/domain/asaas/asaas-gateway.port.js';

const rawCustomer = z.object({
    id: z.string().min(1),
    name: z.string(),
    cpfCnpj: z.string().nullish(),
});

/** Traduz o cliente cru do Asaas, com o documento só em dígitos. */
export function mapAsaasCustomer(raw: unknown): AsaasCustomer {
    const customer = rawCustomer.parse(raw);
    const document = customer.cpfCnpj?.replace(/\D/g, '') ?? '';
    return { id: customer.id, name: customer.name, document: document || null };
}
