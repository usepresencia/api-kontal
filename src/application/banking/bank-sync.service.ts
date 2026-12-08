import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type AsaasIntegrationRecord,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import { BANK_FEEDS, type IBankFeed } from '@/domain/banking/bank-feed.port.js';
import type { BankConnectionRef } from '@/domain/banking/bank-movement.js';
import { MovementReconciler } from './movement-reconciler.service.js';

/** Sobreposição da janela: o extrato é por dia e o último dia pode ter chegado incompleto. */
const OVERLAP_MS = 2 * 86_400_000;

const toConnection = (integration: AsaasIntegrationRecord): BankConnectionRef => ({
    id: integration.id,
    companyId: integration.companyId,
    provider: 'ASAAS',
    cashAccountId: integration.cashAccountId,
    feeAccountId: integration.feeAccountId,
});

/** Alimenta o motor de conciliação com o extrato do banco e com pagamentos avisados pelo webhook. */
@Injectable()
export class BankSyncService {
    private readonly logger = new Logger(BankSyncService.name);

    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        @Inject(BANK_FEEDS) private readonly feeds: IBankFeed[],
        private readonly reconciler: MovementReconciler,
    ) {}

    /** Lê o extrato de cada empresa conectada e concilia; falha em uma não impede as outras. */
    async run(now: Date): Promise<{ read: number; duplicates: number }> {
        const total = { read: 0, duplicates: 0 };
        for (const integration of await this.integrations.listConnected()) {
            try {
                const done = await this.syncStatement(integration, now);
                total.read += done.read;
                total.duplicates += done.duplicates;
            } catch {
                this.logger.warn('Não foi possível ler o extrato de uma empresa.');
            }
        }
        return total;
    }

    /** Concilia o pagamento que o webhook avisou e que não é cobrança do Kontal. */
    async syncPayment(integration: AsaasIntegrationRecord, paymentId: string): Promise<void> {
        const connection = toConnection(integration);
        const movement = await this.feed(connection).movementFromPayment(connection, paymentId);
        if (movement) await this.reconciler.reconcile(connection, movement);
    }

    /** Lê desde o cursor (ou a conexão), concilia e só então avança o cursor. */
    private async syncStatement(integration: AsaasIntegrationRecord, now: Date) {
        const connection = toConnection(integration);
        const since = integration.statementSyncedAt
            ? new Date(integration.statementSyncedAt.getTime() - OVERLAP_MS)
            : integration.connectedAt;
        const movements = await this.feed(connection).fetchMovements(connection, since, now);
        let duplicates = 0;
        for (const movement of movements) {
            const result = await this.reconciler.reconcile(connection, movement);
            if (result.status === 'DUPLICATE') duplicates += 1;
        }
        await this.integrations.markStatementSynced(integration.id, now);
        return { read: movements.length, duplicates };
    }

    private feed(connection: BankConnectionRef): IBankFeed {
        const feed = this.feeds.find(item => item.provider === connection.provider);
        if (!feed) throw new Error(`Sem adaptador para o banco ${connection.provider}.`);
        return feed;
    }
}
