import { Injectable } from '@nestjs/common';
import type {
    AsaasIntegrationPatch,
    AsaasIntegrationRecord,
    IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const toRecord = (row: {
    id: string;
    companyId: string;
    environment: 'SANDBOX' | 'PRODUCTION';
    apiKeyCiphertext: string;
    apiKeyLast4: string;
    webhookTokenHash: string;
    webhookId: string | null;
    webhookStatus: string;
    methods: Array<'PIX' | 'BOLETO' | 'CREDIT_CARD'>;
    chargeByDefault: boolean;
    cashAccountId: string;
    feeAccountId: string | null;
    status: string;
    connectedAt: Date;
    statementSyncedAt: Date | null;
}): AsaasIntegrationRecord => ({
    ...row,
    webhookStatus: row.webhookStatus as AsaasIntegrationRecord['webhookStatus'],
    status: row.status as AsaasIntegrationRecord['status'],
});

@Injectable()
export class AsaasIntegrationPrismaRepository implements IAsaasIntegrationRepository {
    constructor(private readonly db: PrismaService) {}

    async find(companyId: string) {
        const row = await this.db.asaasIntegration.findUnique({ where: { companyId } });
        return row ? toRecord(row) : null;
    }

    async findById(id: string) {
        const row = await this.db.asaasIntegration.findUnique({ where: { id } });
        return row ? toRecord(row) : null;
    }

    async listConnected() {
        const rows = await this.db.asaasIntegration.findMany({
            where: { status: { not: 'DISCONNECTED' }, company: { isActive: true } },
        });
        return rows.map(toRecord);
    }

    async save(record: AsaasIntegrationRecord) {
        const { id, companyId, ...data } = record;
        return toRecord(
            await this.db.asaasIntegration.upsert({
                where: { companyId },
                create: { id, companyId, ...data },
                update: data,
            }),
        );
    }

    async update(companyId: string, patch: AsaasIntegrationPatch) {
        return toRecord(
            await this.db.asaasIntegration.update({ where: { companyId }, data: patch }),
        );
    }

    async markStatementSynced(id: string, syncedAt: Date) {
        await this.db.asaasIntegration.update({
            where: { id },
            data: { statementSyncedAt: syncedAt },
        });
    }

    async remove(companyId: string) {
        const row = await this.db.asaasIntegration.findUnique({
            where: { companyId },
            select: { id: true, _count: { select: { charges: true } } },
        });
        if (!row) return;
        if (row._count.charges === 0) {
            await this.db.asaasIntegration.delete({ where: { companyId } });
            return;
        }
        await this.db.asaasIntegration.update({
            where: { companyId },
            data: {
                status: 'DISCONNECTED',
                apiKeyCiphertext: '',
                webhookId: null,
                webhookTokenHash: '',
            },
        });
    }
}
