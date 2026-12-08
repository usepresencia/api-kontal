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

    async hasParty(companyId: string, document: string) {
        return (await this.db.party.count({ where: { companyId, document } })) > 0;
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
