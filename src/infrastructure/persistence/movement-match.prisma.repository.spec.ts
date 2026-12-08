import { Prisma } from '@prisma/client';
import { MovementMatchPrismaRepository } from '@/infrastructure/persistence/movement-match.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

function makeRepo() {
    const title = { findMany: vi.fn() };
    const party = { count: vi.fn() };
    return {
        title,
        party,
        repo: new MovementMatchPrismaRepository({ title, party } as unknown as PrismaService),
    };
}

describe('MovementMatchPrismaRepository', () => {
    it('openTitlesByDocument filtra por empresa, tipo, abertos e documento da contraparte', async () => {
        const { repo, title } = makeRepo();
        title.findMany.mockResolvedValue([]);
        await repo.openTitlesByDocument('c1', '52998224725', 'INCOME');
        expect(title.findMany.mock.calls[0][0].where).toEqual({
            companyId: 'c1',
            type: 'INCOME',
            status: 'OPEN',
            party: { document: '52998224725', companyId: 'c1' },
        });
    });

    it('devolve o saldo em aberto em centavos, descontando o que já foi baixado', async () => {
        const { repo, title } = makeRepo();
        title.findMany.mockResolvedValue([
            {
                id: 't1',
                amount: new Prisma.Decimal('100.10'),
                settledAmount: new Prisma.Decimal('40.05'),
                expirationDate: new Date('2026-11-20'),
                description: 'Mensalidade',
            },
        ]);
        expect(await repo.openTitlesByDocument('c1', '52998224725', 'INCOME')).toEqual([
            {
                id: 't1',
                remaining: 6005,
                expirationDate: new Date('2026-11-20'),
                description: 'Mensalidade',
            },
        ]);
    });

    it('hasParty procura o documento só dentro da empresa', async () => {
        const { repo, party } = makeRepo();
        party.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
        expect(await repo.hasParty('c1', '52998224725')).toBe(true);
        expect(party.count.mock.calls[0][0].where).toEqual({
            companyId: 'c1',
            document: '52998224725',
        });
        expect(await repo.hasParty('c1', '1')).toBe(false);
    });
});
