import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
    ITitleChargeRepository,
    NewTitleCharge,
    TitleChargePatch,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { PrismaService } from './prisma.service.js';

type Row = Prisma.TitleChargeGetPayload<object>;

const toRecord = (row: Row): TitleChargeRecord => ({
    id: row.id,
    companyId: row.companyId,
    titleId: row.titleId,
    integrationId: row.integrationId,
    asaasPaymentId: row.asaasPaymentId,
    asaasCustomerId: row.asaasCustomerId,
    publicToken: row.publicToken,
    methods: row.methods,
    billingType: row.billingType,
    status: row.status,
    amount: Number(row.amount),
    invoiceUrl: row.invoiceUrl,
    outdated: row.outdated,
    lastError: row.lastError,
    settledEntryId: row.settledEntryId,
    paidMethod: row.paidMethod,
});

@Injectable()
export class TitleChargePrismaRepository implements ITitleChargeRepository {
    constructor(private readonly db: PrismaService) {}

    async findById(id: string) {
        const row = await this.db.titleCharge.findUnique({ where: { id } });
        return row ? toRecord(row) : null;
    }

    async findByTitle(companyId: string, titleId: string) {
        const row = await this.db.titleCharge.findFirst({ where: { companyId, titleId } });
        return row ? toRecord(row) : null;
    }

    async findByToken(publicToken: string) {
        const row = await this.db.titleCharge.findUnique({ where: { publicToken } });
        return row ? toRecord(row) : null;
    }

    async findByPayment(integrationId: string, asaasPaymentId: string) {
        const row = await this.db.titleCharge.findUnique({
            where: { integrationId_asaasPaymentId: { integrationId, asaasPaymentId } },
        });
        return row ? toRecord(row) : null;
    }

    async listOpen(integrationId: string, createdBefore: Date, limit: number) {
        const rows = await this.db.titleCharge.findMany({
            where: {
                integrationId,
                settledEntryId: null,
                status: { in: ['PENDING', 'CONFIRMED', 'OVERDUE'] },
                createdAt: { lt: createdBefore },
            },
            orderBy: { createdAt: 'asc' },
            take: limit,
        });
        return rows.map(toRecord);
    }

    async customerIdForParty(integrationId: string, partyId: string) {
        const row = await this.db.titleCharge.findFirst({
            where: { integrationId, title: { partyId } },
            select: { asaasCustomerId: true },
            orderBy: { createdAt: 'desc' },
        });
        return row?.asaasCustomerId ?? null;
    }

    async create(charge: NewTitleCharge) {
        return toRecord(await this.db.titleCharge.create({ data: charge }));
    }

    async claimSettlement(chargeId: string, expected: string | null, entryId: string | null) {
        const result = await this.db.titleCharge.updateMany({
            where: { id: chargeId, settledEntryId: expected },
            data: { settledEntryId: entryId },
        });
        return result.count === 1;
    }

    async update(id: string, patch: TitleChargePatch) {
        return toRecord(await this.db.titleCharge.update({ where: { id }, data: patch }));
    }
}
