import { PartyEntity } from '@/domain/entities/party.entity.js';
import { PartyPrismaRepository } from '@/infrastructure/persistence/party.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

const party = PartyEntity.create({
    id: 'pt1',
    companyId: 'c1',
    kind: 'SUPPLIER',
    name: 'Copel',
    socialReason: 'Companhia Paranaense de Energia',
    document: '11.222.333/0001-81',
    email: 'a@b.com',
    phone: '41',
    address: null,
    defaultPresetId: 'pr1',
});

const row = {
    id: 'pt1',
    companyId: 'c1',
    kind: 'SUPPLIER',
    name: 'Copel',
    socialReason: 'Companhia Paranaense de Energia',
    document: '11222333000181',
    email: 'a@b.com',
    phone: '41',
    zipCode: null,
    street: null,
    number: null,
    complement: null,
    neighborhood: null,
    city: null,
    state: null,
    isActive: true,
    defaultPresetId: 'pr1',
    createdAt: new Date('2026-01-01'),
    defaultPreset: { name: 'Energia elétrica' },
};

function makeRepo() {
    const partyModel = {
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
    };
    const title = { count: vi.fn() };
    const prisma = {
        party: partyModel,
        title,
        $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
    };
    return {
        partyModel,
        title,
        repo: new PartyPrismaRepository(prisma as unknown as PrismaService),
    };
}

describe('PartyPrismaRepository', () => {
    it('findById escopa pelo tenant e devolve o nome do preset padrão', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.findFirst.mockResolvedValue(row);
        const view = await repo.findById('c1', 'pt1');
        expect(partyModel.findFirst.mock.calls[0][0].where).toEqual({ id: 'pt1', companyId: 'c1' });
        expect(view?.defaultPresetName).toBe('Energia elétrica');
        expect(view?.party.document).toBe('11222333000181');
    });

    it('findById de outro tenant devolve null', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.findFirst.mockResolvedValue(null);
        expect(await repo.findById('outro', 'pt1')).toBeNull();
    });

    it('list filtra por tipo, status e busca (nome, razão social e dígitos do documento)', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.findMany.mockResolvedValue([row]);
        partyModel.count.mockResolvedValue(1);
        const page = await repo.list(
            'c1',
            { kind: 'SUPPLIER', isActive: true, search: '11.222' },
            { page: 2, pageSize: 10 },
        );
        const args = partyModel.findMany.mock.calls[0][0];
        expect(args.where).toMatchObject({ companyId: 'c1', kind: 'SUPPLIER', isActive: true });
        expect(args.where.OR).toHaveLength(3);
        expect(args.skip).toBe(10);
        expect(page).toMatchObject({ page: 2, pageSize: 10, total: 1 });
    });

    it('documentOwnerKind consulta o tenant, ignora o próprio id e devolve o papel de quem tem o documento', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.findFirst.mockResolvedValue({ kind: 'CLIENT' });
        expect(await repo.documentOwnerKind('c1', '11222333000181', 'pt1')).toBe('CLIENT');
        partyModel.findFirst.mockResolvedValueOnce(null);
        expect(await repo.documentOwnerKind('c1', '00000000000')).toBeNull();
        expect(partyModel.findFirst.mock.calls[0][0].where).toEqual({
            companyId: 'c1',
            document: '11222333000181',
            id: { not: 'pt1' },
        });
    });

    it('isInUse conta os títulos e presetDefaultKinds lista os papéis de quem usa o preset', async () => {
        const { repo, title, partyModel } = makeRepo();
        title.count.mockResolvedValue(1);
        partyModel.findMany.mockResolvedValue([{ kind: 'CLIENT' }, { kind: 'SUPPLIER' }]);
        expect(await repo.isInUse('pt1')).toBe(true);
        expect(await repo.presetDefaultKinds('pr1')).toEqual(['CLIENT', 'SUPPLIER']);
        expect(partyModel.findMany.mock.calls[0][0]).toMatchObject({
            where: { defaultPresetId: 'pr1' },
            distinct: ['kind'],
        });
    });

    it('create grava o endereço em colunas e delete escopa pelo tenant', async () => {
        const { repo, partyModel } = makeRepo();
        await repo.create(party);
        expect(partyModel.create.mock.calls[0][0].data).toMatchObject({
            id: 'pt1',
            document: '11222333000181',
            zipCode: null,
        });
        await repo.delete('c1', 'pt1');
        expect(partyModel.deleteMany).toHaveBeenCalledWith({
            where: { id: 'pt1', companyId: 'c1' },
        });
    });

    it('create converte a violação do índice único em PARTY_DOCUMENT_TAKEN com o papel de quem gravou antes', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
        partyModel.findFirst.mockResolvedValue({ kind: 'CLIENT' });
        await expect(repo.create(party)).rejects.toMatchObject({
            code: 'PARTY_DOCUMENT_TAKEN',
            message: 'Já existe um cliente com este documento',
        });
    });

    it('a busca só procura no documento quando o termo é numérico', async () => {
        const { repo, partyModel } = makeRepo();
        partyModel.findMany.mockResolvedValue([]);
        partyModel.count.mockResolvedValue(0);
        await repo.list('c1', { search: 'Loja 12' }, { page: 1, pageSize: 10 });
        expect(partyModel.findMany.mock.calls[0][0].where.OR).toHaveLength(2);
        await repo.list('c1', { search: '11.222' }, { page: 1, pageSize: 10 });
        expect(partyModel.findMany.mock.calls[1][0].where.OR).toHaveLength(3);
    });

    it('hasTitlesOfType conta os títulos do tipo', async () => {
        const { repo, title } = makeRepo();
        title.count.mockResolvedValue(2);
        expect(await repo.hasTitlesOfType('pt1', 'EXPENSE')).toBe(true);
        expect(title.count).toHaveBeenCalledWith({ where: { partyId: 'pt1', type: 'EXPENSE' } });
    });
});
