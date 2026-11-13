import { Injectable } from '@nestjs/common';
import type {
    IPendingSettlementRepository,
    NewPendingSettlement,
    PendingPayload,
    PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const toRecord = (row: {
    id: string;
    companyId: string;
    chargeId: string;
    titleId: string;
    reason: PendingSettlementRecord['reason'];
    missingRole: string | null;
    status: PendingSettlementRecord['status'];
    payload: unknown;
    lastNotifiedAt: Date | null;
    createdAt: Date;
}): PendingSettlementRecord => ({ ...row, payload: row.payload as PendingPayload });

@Injectable()
export class PendingSettlementPrismaRepository implements IPendingSettlementRepository {
    constructor(private readonly db: PrismaService) {}

    async openOrUpdate(input: NewPendingSettlement) {
        const open = await this.db.pendingSettlement.findFirst({
            where: { chargeId: input.chargeId, status: 'OPEN' },
        });
        if (open) {
            const updated = await this.db.pendingSettlement.update({
                where: { id: open.id },
                data: {
                    reason: input.reason,
                    missingRole: input.missingRole as never,
                    payload: input.payload as never,
                },
            });
            return { record: toRecord(updated), created: false };
        }
        const created = await this.db.pendingSettlement.create({
            data: {
                ...input,
                missingRole: input.missingRole as never,
                payload: input.payload as never,
            },
        });
        return { record: toRecord(created), created: true };
    }

    async findById(companyId: string, id: string) {
        const row = await this.db.pendingSettlement.findFirst({ where: { id, companyId } });
        return row ? toRecord(row) : null;
    }

    async listOpen(companyId: string) {
        const rows = await this.db.pendingSettlement.findMany({
            where: { companyId, status: 'OPEN' },
            orderBy: { createdAt: 'asc' },
        });
        return rows.map(toRecord);
    }

    async listDueForReminder(notifiedBefore: Date) {
        const rows = await this.db.pendingSettlement.findMany({
            where: {
                status: 'OPEN',
                OR: [{ lastNotifiedAt: null }, { lastNotifiedAt: { lt: notifiedBefore } }],
            },
            orderBy: { createdAt: 'asc' },
            take: 200,
        });
        return rows.map(toRecord);
    }

    async markNotified(id: string, at: Date) {
        await this.db.pendingSettlement.update({ where: { id }, data: { lastNotifiedAt: at } });
    }

    async resolveById(id: string, resolvedById: string) {
        await this.db.pendingSettlement.updateMany({
            where: { id, status: 'OPEN' },
            data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById },
        });
    }

    async resolveByCharge(chargeId: string, resolvedById: string | null) {
        await this.db.pendingSettlement.updateMany({
            where: { chargeId, status: 'OPEN' },
            data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById },
        });
    }
}
