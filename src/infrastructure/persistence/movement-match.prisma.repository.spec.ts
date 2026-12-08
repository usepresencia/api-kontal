import { Prisma } from '@prisma/client';
import { MovementMatchPrismaRepository } from '@/infrastructure/persistence/movement-match.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

function makeRepo() {
    const title = { findMany: vi.fn() };
    return {
        title,
        repo: new MovementMatchPrismaRepository({ title } as unknown as PrismaService),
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
});

describe('MovementMatchPrismaRepository: contraparte e históricos', () => {
    function makeFull() {
        const party = { findFirst: vi.fn() };
        const preset = { findMany: vi.fn().mockResolvedValue([]) };
        return {
            party,
            preset,
            repo: new MovementMatchPrismaRepository({ party, preset } as unknown as PrismaService),
        };
    }

    it('findParty procura o documento só dentro da empresa e devolve o histórico padrão', async () => {
        const { repo, party } = makeFull();
        party.findFirst.mockResolvedValue({ id: 'p1', defaultPresetId: 'h1' });
        expect(await repo.findParty('c1', '52998224725', 'INCOME')).toEqual({
            id: 'p1',
            defaultPresetId: 'h1',
        });
        expect(party.findFirst.mock.calls[0][0].where).toEqual({
            companyId: 'c1',
            document: '52998224725',
            kind: { in: ['CLIENT', 'BOTH'] },
        });
    });

    it('findParty de saída só aceita fornecedor ou ambos', async () => {
        const { repo, party } = makeFull();
        party.findFirst.mockResolvedValue(null);
        await repo.findParty('c1', '11222333000181', 'EXPENSE');
        expect(party.findFirst.mock.calls[0][0].where.kind).toEqual({ in: ['SUPPLIER', 'BOTH'] });
    });

    it('presetsUsedBy traz só históricos ativos usados em títulos da contraparte', async () => {
        const { repo, preset } = makeFull();
        await repo.presetsUsedBy('c1', 'p1', 'INCOME');
        expect(preset.findMany.mock.calls[0][0].where).toEqual({
            isActive: true,
            titles: { some: { companyId: 'c1', partyId: 'p1', type: 'INCOME' } },
        });
    });

    it('activePresets traz os ativos usados em títulos do tipo na empresa, os mais usados primeiro', async () => {
        const { repo, preset } = makeFull();
        await repo.activePresets('c1', 'INCOME');
        const args = preset.findMany.mock.calls[0][0];
        expect(args.where).toEqual({
            isActive: true,
            titles: { some: { companyId: 'c1', type: 'INCOME' } },
        });
        expect(args.orderBy[0]).toEqual({ titles: { _count: 'desc' } });
    });
});
