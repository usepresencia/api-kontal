import { Prisma } from '@prisma/client';
import type { BankConnectionRef, NormalizedMovement } from '@/domain/banking/bank-movement.js';
import { BankMovementPrismaRepository } from '@/infrastructure/persistence/bank-movement.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'a1',
    feeAccountId: null,
};

const movement: NormalizedMovement = {
    externalId: 'ftn_1',
    direction: 'IN',
    kind: 'PAYMENT',
    amount: 9999,
    occurredAt: new Date('2026-11-17T00:00:00Z'),
    method: 'PIX',
    counterparty: { name: 'Maria Exemplo', document: '52998224725' },
    description: 'Cobrança recebida',
    externalPaymentId: 'pay_1',
};

const row = {
    id: 'm1',
    companyId: 'c1',
    connectionId: 'i1',
    provider: 'ASAAS',
    externalId: 'ftn_1',
    direction: 'IN',
    kind: 'PAYMENT',
    amount: new Prisma.Decimal('99.99'),
    occurredAt: new Date('2026-11-17T00:00:00Z'),
    method: 'PIX',
    counterpartyName: 'Maria Exemplo',
    counterpartyDoc: '52998224725',
    description: 'Cobrança recebida',
    externalPaymentId: 'pay_1',
    status: 'RECEIVED',
    pendingReason: null,
    titleId: null,
    entryId: null,
    journalId: null,
    transferAccountId: null,
    suggestions: null,
    notifiedAt: null,
    resolvedById: null,
    resolvedAt: null,
};

function makeRepo() {
    const model = {
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        groupBy: vi.fn(),
    };
    return {
        model,
        repo: new BankMovementPrismaRepository({ bankMovement: model } as unknown as PrismaService),
    };
}

describe('BankMovementPrismaRepository', () => {
    it('record grava em centavos e devolve o registro com o valor em centavos', async () => {
        const { repo, model } = makeRepo();
        model.create.mockResolvedValue(row);
        const record = await repo.record(connection, movement);
        expect(model.create.mock.calls[0][0].data).toMatchObject({
            companyId: 'c1',
            connectionId: 'i1',
            externalId: 'ftn_1',
            amount: new Prisma.Decimal('99.99'),
            counterpartyDoc: '52998224725',
        });
        expect(record).toMatchObject({ id: 'm1', amount: 9999, status: 'RECEIVED' });
        expect(record?.counterparty).toEqual({ name: 'Maria Exemplo', document: '52998224725' });
    });

    it('record devolve null quando a movimentação já existe na conexão', async () => {
        const { repo, model } = makeRepo();
        model.create.mockRejectedValue(
            new Prisma.PrismaClientKnownRequestError('duplicada', {
                code: 'P2002',
                clientVersion: 'test',
            }),
        );
        expect(await repo.record(connection, movement)).toBeNull();
    });

    it('record repassa os outros erros', async () => {
        const { repo, model } = makeRepo();
        model.create.mockRejectedValue(new Error('falha'));
        await expect(repo.record(connection, movement)).rejects.toThrow('falha');
    });

    it('resolve só troca quando o status atual é o esperado', async () => {
        const { repo, model } = makeRepo();
        model.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
        const patch = { status: 'CONCILIATED' as const, titleId: 't1', entryId: 'e1' };
        expect(await repo.resolve('m1', 'RECEIVED', patch)).toBe(true);
        expect(await repo.resolve('m1', 'RECEIVED', patch)).toBe(false);
        expect(model.updateMany.mock.calls[0][0]).toEqual({
            where: { id: 'm1', status: 'RECEIVED' },
            data: { status: 'CONCILIATED', titleId: 't1', entryId: 'e1', pendingReason: null },
        });
    });

    it('resolve guarda o motivo da pendência', async () => {
        const { repo, model } = makeRepo();
        model.updateMany.mockResolvedValue({ count: 1 });
        await repo.resolve('m1', 'RECEIVED', { status: 'PENDING', pendingReason: 'AMBIGUOUS' });
        expect(model.updateMany.mock.calls[0][0].data).toMatchObject({
            status: 'PENDING',
            pendingReason: 'AMBIGUOUS',
        });
    });

    it('resolve apaga o título e o lançamento quando recebe null', async () => {
        const { repo, model } = makeRepo();
        model.updateMany.mockResolvedValue({ count: 1 });
        await repo.resolve('m1', 'CONCILIATED', {
            status: 'PENDING',
            titleId: null,
            entryId: null,
            pendingReason: 'PERIOD_CLOSED',
        });
        expect(model.updateMany.mock.calls[0][0].data).toMatchObject({
            titleId: null,
            entryId: null,
        });
    });

    it('findByPayment acha pelo pagamento do banco dentro da conexão', async () => {
        const { repo, model } = makeRepo();
        model.findFirst.mockResolvedValue(row);
        const found = await repo.findByPayment('i1', 'pay_1');
        expect(model.findFirst.mock.calls[0][0].where).toEqual({
            connectionId: 'i1',
            externalPaymentId: 'pay_1',
        });
        expect(found?.externalPaymentId).toBe('pay_1');
        model.findFirst.mockResolvedValue(null);
        expect(await repo.findByPayment('i1', 'pay_x')).toBeNull();
    });

    it('findById escopa pela empresa', async () => {
        const { repo, model } = makeRepo();
        model.findFirst.mockResolvedValue(row);
        expect((await repo.findById('c1', 'm1'))?.id).toBe('m1');
        expect(model.findFirst.mock.calls[0][0].where).toEqual({ id: 'm1', companyId: 'c1' });
        model.findFirst.mockResolvedValue(null);
        expect(await repo.findById('c2', 'm1')).toBeNull();
    });

    it('listByStatus filtra por empresa e status, mais recentes primeiro', async () => {
        const { repo, model } = makeRepo();
        model.findMany.mockResolvedValue([row]);
        expect(await repo.listByStatus('c1', 'PENDING')).toHaveLength(1);
        const args = model.findMany.mock.calls[0][0];
        expect(args.where).toEqual({ companyId: 'c1', status: 'PENDING' });
        expect(args.orderBy).toEqual([{ occurredAt: 'desc' }, { createdAt: 'desc' }]);
    });

    it('listPendingByKind filtra por conexão, tipo e PENDING, mais antigas primeiro', async () => {
        const { repo, model } = makeRepo();
        model.findMany.mockResolvedValue([row]);
        expect(await repo.listPendingByKind('i1', 'FEE')).toHaveLength(1);
        const args = model.findMany.mock.calls[0][0];
        expect(args.where).toEqual({ connectionId: 'i1', kind: 'FEE', status: 'PENDING' });
        expect(args.orderBy).toEqual([{ occurredAt: 'asc' }, { createdAt: 'asc' }]);
    });

    it('listDueForReminder só pega pendentes nunca avisadas ou avisadas antes do limite', async () => {
        const { repo, model } = makeRepo();
        model.findMany.mockResolvedValue([]);
        const before = new Date('2026-12-06T12:00:00Z');
        await repo.listDueForReminder(before);
        expect(model.findMany.mock.calls[0][0].where).toMatchObject({
            status: 'PENDING',
            OR: [{ notifiedAt: null }, { notifiedAt: { lt: before } }],
            connection: { status: { not: 'DISCONNECTED' }, company: { isActive: true } },
        });
    });

    it('markNotified grava o momento do aviso', async () => {
        const { repo, model } = makeRepo();
        const at = new Date('2026-12-07T12:00:00Z');
        await repo.markNotified('m1', at);
        expect(model.update).toHaveBeenCalledWith({
            where: { id: 'm1' },
            data: { notifiedAt: at },
        });
    });

    it('resolve grava as sugestões e, com quem decidiu, também o momento', async () => {
        const { repo, model } = makeRepo();
        model.updateMany.mockResolvedValue({ count: 1 });
        const suggestions = { titles: [], presets: [], accounts: [] };
        await repo.resolve('m1', 'RECEIVED', { status: 'PENDING', suggestions });
        expect(model.updateMany.mock.calls[0][0].data).toMatchObject({ suggestions });
        expect(model.updateMany.mock.calls[0][0].data).not.toHaveProperty('resolvedAt');
        await repo.resolve('m1', 'PENDING', { status: 'IGNORED', resolvedById: 'u1' });
        expect(model.updateMany.mock.calls[1][0].data).toMatchObject({
            resolvedById: 'u1',
            resolvedAt: expect.any(Date),
        });
    });

    it('lê journalId e transferAccountId e os grava no resolve', async () => {
        const { repo, model } = makeRepo();
        model.findFirst.mockResolvedValue({ ...row, journalId: 'j1', transferAccountId: 'a1' });
        expect(await repo.findById('c1', 'm1')).toMatchObject({
            journalId: 'j1',
            transferAccountId: 'a1',
        });
        model.updateMany.mockResolvedValue({ count: 1 });
        await repo.resolve('m1', 'PENDING', {
            status: 'JOURNALED',
            journalId: 'j1',
            transferAccountId: 'a1',
        });
        expect(model.updateMany.mock.calls[0][0].data).toMatchObject({
            journalId: 'j1',
            transferAccountId: 'a1',
        });
    });

    it('listOpenTransferCandidates filtra empresa, outras conexões, pendentes de conta, sentido, valor e janela', async () => {
        const { repo, model } = makeRepo();
        model.findMany.mockResolvedValue([row]);
        const from = new Date('2026-12-03T00:00:00Z');
        const to = new Date('2026-12-07T00:00:00Z');
        const found = await repo.listOpenTransferCandidates('c1', 'i1', {
            direction: 'OUT',
            amount: 50000,
            from,
            to,
        });
        expect(found).toHaveLength(1);
        expect(model.findMany.mock.calls[0][0].where).toEqual({
            companyId: 'c1',
            connectionId: { not: 'i1' },
            status: 'PENDING',
            pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
            direction: 'OUT',
            amount: new Prisma.Decimal('500.00'),
            occurredAt: { gte: from, lte: to },
        });
    });

    describe('listResolvedTransferCandidates', () => {
        const query = {
            direction: 'OUT' as const,
            amount: 50000,
            from: new Date('2026-12-03T00:00:00Z'),
            to: new Date('2026-12-07T00:00:00Z'),
            transferAccountId: 'cashA',
        };

        it('filtra empresa, outras conexões, resolvidas com lançamento, conta escolhida, sentido, valor e janela', async () => {
            const { repo, model } = makeRepo();
            model.findMany.mockResolvedValue([]);
            await repo.listResolvedTransferCandidates('c1', 'i1', query);
            expect(model.findMany.mock.calls[0][0].where).toEqual({
                companyId: 'c1',
                connectionId: { not: 'i1' },
                status: 'JOURNALED',
                journalId: { not: null },
                transferAccountId: 'cashA',
                direction: 'OUT',
                amount: new Prisma.Decimal('500.00'),
                occurredAt: { gte: query.from, lte: query.to },
            });
            expect(model.groupBy).not.toHaveBeenCalled();
        });

        it('descarta quem tem lançamento partilhado com outra movimentação', async () => {
            const { repo, model } = makeRepo();
            model.findMany.mockResolvedValue([
                { ...row, id: 'free', journalId: 'j1' },
                { ...row, id: 'paired', journalId: 'j2' },
            ]);
            model.groupBy.mockResolvedValue([
                { journalId: 'j1', _count: { _all: 1 } },
                { journalId: 'j2', _count: { _all: 2 } },
            ]);
            const found = await repo.listResolvedTransferCandidates('c1', 'i1', query);
            expect(found.map(item => item.id)).toEqual(['free']);
        });
    });
});
