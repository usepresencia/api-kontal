import { Inject, Injectable } from '@nestjs/common';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type AsaasIntegrationRecord,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { IBankConnectionRepository } from '@/domain/banking/bank-connection.repository.interface.js';
import type { BankConnectionRef } from '@/domain/banking/bank-movement.js';

const toRef = (integration: AsaasIntegrationRecord): BankConnectionRef => ({
    id: integration.id,
    companyId: integration.companyId,
    provider: 'ASAAS',
    cashAccountId: integration.cashAccountId,
    feeAccountId: integration.feeAccountId,
});

/** Conexões bancárias vindas das integrações do Asaas. */
@Injectable()
export class AsaasBankConnections implements IBankConnectionRepository {
    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
    ) {}

    async findById(id: string) {
        const integration = await this.integrations.findById(id);
        return integration ? toRef(integration) : null;
    }

    async findActiveByCompany(companyId: string) {
        const integration = await this.integrations.find(companyId);
        return integration && integration.status !== 'DISCONNECTED' ? toRef(integration) : null;
    }

    async listActive() {
        const integrations = await this.integrations.listConnected();
        return integrations.map(integration => ({
            ...toRef(integration),
            connectedAt: integration.connectedAt,
            statementSyncedAt: integration.statementSyncedAt,
        }));
    }

    markStatementSynced(id: string, at: Date) {
        return this.integrations.markStatementSynced(id, at);
    }
}
