import { Injectable } from '@nestjs/common';
import type {
    IMovementMatchRepository,
    OpenTitleCandidate,
} from '@/domain/banking/movement-match.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const toCents = (value: unknown) => Math.round(Number(value) * 100);

@Injectable()
export class MovementMatchPrismaRepository implements IMovementMatchRepository {
    constructor(private readonly db: PrismaService) {}

    async companyDocument(companyId: string) {
        const company = await this.db.company.findUnique({
            where: { id: companyId },
            select: { cnpj: true },
        });
        return company ? company.cnpj.replace(/\D/g, '') : null;
    }

    async transferAccounts(companyId: string, excludeAccountId: string) {
        const accounts = await this.db.billingAccount.findMany({
            where: {
                id: { not: excludeAccountId },
                isActive: true,
                accountType: 'ANALYTIC',
                nature: 'ASSET',
                billingPlan: { companyId, accounts: { some: { id: excludeAccountId } } },
                titlesAsControl: { none: {} },
                presetAccounts: { none: { role: { in: ['receivable', 'payable'] } } },
            },
            select: { id: true, name: true, code: true },
        });
        return accounts;
    }

    findParty(companyId: string, document: string, type: 'INCOME' | 'EXPENSE') {
        return this.db.party.findFirst({
            where: {
                companyId,
                document,
                kind: { in: type === 'INCOME' ? ['CLIENT', 'BOTH'] : ['SUPPLIER', 'BOTH'] },
            },
            select: { id: true, defaultPresetId: true },
        });
    }

    presetsUsedBy(companyId: string, partyId: string, type: 'INCOME' | 'EXPENSE') {
        return this.db.preset.findMany({
            where: { isActive: true, titles: { some: { companyId, partyId, type } } },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
        });
    }

    activePresets(companyId: string, type: 'INCOME' | 'EXPENSE') {
        return this.db.preset.findMany({
            where: { isActive: true, titles: { some: { companyId, type } } },
            select: { id: true, name: true },
            orderBy: [{ titles: { _count: 'desc' } }, { name: 'asc' }],
        });
    }

    async openTitlesByDocument(
        companyId: string,
        document: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<OpenTitleCandidate[]> {
        const rows = await this.db.title.findMany({
            where: { companyId, type, status: 'OPEN', party: { document, companyId } },
            select: {
                id: true,
                amount: true,
                settledAmount: true,
                expirationDate: true,
                description: true,
            },
            orderBy: { expirationDate: 'asc' },
        });
        return rows.map(row => ({
            id: row.id,
            remaining: toCents(row.amount) - toCents(row.settledAmount),
            expirationDate: row.expirationDate,
            description: row.description,
        }));
    }
}
