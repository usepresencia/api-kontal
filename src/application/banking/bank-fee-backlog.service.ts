import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AsaasIntegrationHooks } from '@/application/asaas/asaas-integration-hooks.js';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type AsaasIntegrationRecord,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { toConnectionRef } from './connection-ref.js';
import { MovementReconciler } from './movement-reconciler.service.js';

/** Reprocessa as tarifas que ficaram paradas por falta de conta de tarifas ou de período aberto. */
@Injectable()
export class BankFeeBacklog implements OnModuleInit {
    private readonly logger = new Logger(BankFeeBacklog.name);

    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        private readonly reconciler: MovementReconciler,
        private readonly hooks: AsaasIntegrationHooks,
    ) {}

    /** Passa a reprocessar as tarifas da empresa assim que a conta de tarifas é configurada. */
    onModuleInit(): void {
        this.hooks.onFeeAccountSet(companyId => this.reprocess(companyId));
    }

    /** Reprocessa as tarifas pendentes da empresa; devolve quantas foram lançadas. */
    async reprocess(companyId: string): Promise<number> {
        const integration = await this.integrations.find(companyId);
        return integration ? this.reprocessConnection(integration) : 0;
    }

    /** Reprocessa as tarifas pendentes de todas as conexões ativas; devolve quantas foram lançadas. */
    async reprocessAll(): Promise<number> {
        let journaled = 0;
        for (const integration of await this.integrations.listConnected())
            journaled += await this.reprocessConnection(integration);
        return journaled;
    }

    private async reprocessConnection(integration: AsaasIntegrationRecord): Promise<number> {
        if (!integration.feeAccountId || integration.status === 'DISCONNECTED') return 0;
        const connection = toConnectionRef(integration);
        let journaled = 0;
        for (const record of await this.movements.listPendingByKind(integration.id, 'FEE')) {
            try {
                const result = await this.reconciler.retry(connection, record);
                if (result.status === 'JOURNALED') journaled += 1;
            } catch {
                this.logger.warn('Não foi possível reprocessar uma tarifa pendente.');
            }
        }
        return journaled;
    }
}
