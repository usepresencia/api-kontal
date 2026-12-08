import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { BankConnectionRef } from '@/domain/banking/bank-movement.js';

/** Conexão do banco, para o motor, a partir da integração do Asaas. */
export const toConnectionRef = (integration: AsaasIntegrationRecord): BankConnectionRef => ({
    id: integration.id,
    companyId: integration.companyId,
    provider: 'ASAAS',
    cashAccountId: integration.cashAccountId,
    feeAccountId: integration.feeAccountId,
});
