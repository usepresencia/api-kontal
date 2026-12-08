import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AsaasIntegrationHooks } from '@/application/asaas/asaas-integration-hooks.js';
import {
    BANK_CONNECTION_REPOSITORY,
    type IBankConnectionRepository,
} from '@/domain/banking/bank-connection.repository.interface.js';
import type { BankConnectionRef } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { MovementReconciler } from './movement-reconciler.service.js';

/** Reprocessa as tarifas que ficaram paradas por falta de conta de tarifas ou de período aberto. */
@Injectable()
export class BankFeeBacklog implements OnModuleInit {
    private readonly logger = new Logger(BankFeeBacklog.name);

    constructor(
        @Inject(BANK_CONNECTION_REPOSITORY)
        private readonly connections: IBankConnectionRepository,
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
        const connection = await this.connections.findActiveByCompany(companyId);
        return connection ? this.reprocessConnection(connection) : 0;
    }

    /** Reprocessa as tarifas pendentes de todas as conexões ativas; devolve quantas foram lançadas. */
    async reprocessAll(): Promise<number> {
        let journaled = 0;
        for (const connection of await this.connections.listActive())
            journaled += await this.reprocessConnection(connection);
        return journaled;
    }

    private async reprocessConnection(connection: BankConnectionRef): Promise<number> {
        if (!connection.feeAccountId) return 0;
        let journaled = 0;
        for (const record of await this.movements.listPendingByKind(connection.id, 'FEE')) {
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
