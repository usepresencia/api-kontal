import type { BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { BankMovementsService } from './bank-movements.service.js';

const record = (patch: Partial<BankMovementRecord> = {}): BankMovementRecord =>
    ({
        id: 'm1',
        companyId: 'c1',
        connectionId: 'i1',
        direction: 'IN',
        status: 'PENDING',
        pendingReason: 'NO_MATCH',
        amount: 10000,
        method: 'PIX',
        occurredAt: new Date('2026-12-01T00:00:00Z'),
        suggestions: null,
        description: '',
        ...patch,
    }) as BankMovementRecord;

const openTitle = (remaining = 10000, patch: Record<string, unknown> = {}) => ({
    title: { type: 'INCOME', status: 'OPEN', remainingAmount: remaining, ...patch },
});

function setup(
    options: {
        found?: BankMovementRecord | null;
        title?: ReturnType<typeof openTitle> | null;
        reserved?: boolean;
        entry?: () => Promise<unknown>;
        create?: () => Promise<{ titleId: string }>;
        journalFee?: () => Promise<{ journalId: string }>;
        feeAccountId?: string | null;
        journalTransfer?: () => Promise<{ journalId: string }>;
    } = {},
) {
    const movements = {
        findById: vi.fn((_c: string, _i: string) =>
            Promise.resolve(options.found === undefined ? record() : options.found),
        ),
        listByStatus: vi.fn(() => Promise.resolve([record()])),
        resolve: vi.fn((..._args: unknown[]) => Promise.resolve(options.reserved ?? true)),
    };
    const integrations = {
        findById: vi.fn(() =>
            Promise.resolve({
                id: 'i1',
                companyId: 'c1',
                cashAccountId: 'cash1',
                feeAccountId: options.feeAccountId === undefined ? 'fee1' : options.feeAccountId,
            }),
        ),
    };
    const titles = {
        find: vi.fn(() =>
            Promise.resolve(options.title === undefined ? openTitle() : options.title),
        ),
    };
    const createEntry = { execute: vi.fn(options.entry ?? (() => Promise.resolve({}))) };
    const titleCreator = {
        createAndSettle: vi.fn(options.create ?? (() => Promise.resolve({ titleId: 'tnew' }))),
    };
    const feeJournaler = {
        journal: vi.fn(options.journalFee ?? (() => Promise.resolve({ journalId: 'j1' }))),
    };
    const transferJournaler = {
        journal: vi.fn(options.journalTransfer ?? (() => Promise.resolve({ journalId: 'jt' }))),
    };
    const service = new BankMovementsService(
        movements as never,
        integrations as never,
        titles as never,
        createEntry as never,
        titleCreator as never,
        feeJournaler as never,
        transferJournaler as never,
    );
    return { service, movements, createEntry, titleCreator, feeJournaler, transferJournaler };
}

const rejects = (promise: Promise<unknown>, code: string) =>
    expect(promise).rejects.toMatchObject({ code });

describe('BankMovementsService', () => {
    it('list pede só as pendentes da empresa e devolve valores em reais', async () => {
        const { service, movements } = setup();
        const [item] = await service.list('c1');
        expect(movements.listByStatus).toHaveBeenCalledWith('c1', 'PENDING');
        expect(item).toMatchObject({ id: 'm1', amount: '100.00', pendingReason: 'NO_MATCH' });
    });

    it('ignore troca PENDING por IGNORED registrando quem decidiu', async () => {
        const { service, movements } = setup();
        await service.ignore('c1', 'u1', 'm1');
        expect(movements.resolve).toHaveBeenCalledWith('m1', 'PENDING', {
            status: 'IGNORED',
            resolvedById: 'u1',
        });
    });

    it('movimentação inexistente ou de outra empresa é BANK_MOVEMENT_NOT_FOUND', async () => {
        const { service, movements } = setup({ found: null });
        await rejects(service.ignore('c2', 'u1', 'm1'), ErrorCode.BANK_MOVEMENT_NOT_FOUND);
        expect(movements.findById).toHaveBeenCalledWith('c2', 'm1');
    });

    it.each(['ignore', 'link', 'create'] as const)(
        '%s em movimentação que saiu de PENDING falha sem lançar',
        async action => {
            const { service, createEntry, titleCreator } = setup({
                found: record({ status: 'CONCILIATED' }),
            });
            const call = {
                ignore: () => service.ignore('c1', 'u1', 'm1'),
                link: () => service.linkTitle('c1', 'u1', 'm1', 't1'),
                create: () =>
                    service.createTitle('c1', 'u1', 'm1', { partyId: 'p', presetId: 'h' }),
            }[action]();
            await rejects(call, ErrorCode.BANK_MOVEMENT_NOT_PENDING);
            expect(createEntry.execute).not.toHaveBeenCalled();
            expect(titleCreator.createAndSettle).not.toHaveBeenCalled();
        },
    );

    it('corrida: perder a reserva falha com BANK_MOVEMENT_NOT_PENDING sem lançar', async () => {
        const { service, createEntry } = setup({ reserved: false });
        await rejects(
            service.linkTitle('c1', 'u1', 'm1', 't1'),
            ErrorCode.BANK_MOVEMENT_NOT_PENDING,
        );
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('linkTitle com saldo igual baixa e marca CONCILIATED com título e lançamento', async () => {
        const { service, movements, createEntry } = setup();
        await service.linkTitle('c1', 'u1', 'm1', 't1');
        const [, , input] = createEntry.execute.mock.calls[0] as unknown as [
            string,
            string,
            { entryId: string; principal: number; billingAccountId: string },
        ];
        expect(input).toMatchObject({ principal: 10000, billingAccountId: 'cash1' });
        expect(movements.resolve).toHaveBeenCalledWith('m1', 'PENDING', {
            status: 'CONCILIATED',
            titleId: 't1',
            entryId: input.entryId,
            resolvedById: 'u1',
        });
    });

    it('linkTitle recusa saldo diferente e título de outra empresa', async () => {
        const diff = setup({ title: openTitle(5000) });
        await rejects(
            diff.service.linkTitle('c1', 'u1', 'm1', 't1'),
            ErrorCode.BANK_MOVEMENT_AMOUNT_MISMATCH,
        );
        const other = setup({ title: null });
        await rejects(other.service.linkTitle('c1', 'u1', 'm1', 't1'), ErrorCode.TITLE_NOT_FOUND);
        expect(diff.createEntry.execute).not.toHaveBeenCalled();
        expect(other.createEntry.execute).not.toHaveBeenCalled();
    });

    it('linkTitle recusa título que não é a receber ou já está baixado', async () => {
        const expense = setup({ title: openTitle(10000, { type: 'EXPENSE' }) });
        await rejects(expense.service.linkTitle('c1', 'u1', 'm1', 't1'), ErrorCode.TITLE_NOT_FOUND);
        const settled = setup({ title: openTitle(10000, { status: 'SETTLED' }) });
        await rejects(settled.service.linkTitle('c1', 'u1', 'm1', 't1'), ErrorCode.TITLE_NOT_OPEN);
    });

    it('sem meio de pagamento do banco exige o do dono', async () => {
        const { service, createEntry } = setup({ found: record({ method: null }) });
        await rejects(service.linkTitle('c1', 'u1', 'm1', 't1'), ErrorCode.VALIDATION_ERROR);
        await service.linkTitle('c1', 'u1', 'm1', 't1', { paymentMethod: 'CASH' });
        expect(createEntry.execute).toHaveBeenCalledTimes(1);
    });

    it('bloqueio do razão devolve a movimentação a PENDING e relança o erro', async () => {
        const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
        const { service, movements } = setup({ entry: () => Promise.reject(error) });
        await expect(service.linkTitle('c1', 'u1', 'm1', 't1')).rejects.toBe(error);
        expect(movements.resolve).toHaveBeenLastCalledWith('m1', 'CONCILIATED', {
            status: 'PENDING',
            titleId: null,
            entryId: null,
            pendingReason: 'NO_MATCH',
            resolvedById: null,
        });
    });

    it('createTitle usa o cliente e o histórico escolhidos e marca CREATED com o título', async () => {
        const { service, movements, titleCreator } = setup();
        await service.createTitle('c1', 'u1', 'm1', { partyId: 'p1', presetId: 'h1' });
        const [, , party, method] = titleCreator.createAndSettle.mock.calls[0] as unknown as [
            unknown,
            unknown,
            unknown,
            unknown,
        ];
        expect(party).toEqual({ id: 'p1', presetId: 'h1' });
        expect(method).toBe('PIX');
        expect(movements.resolve).toHaveBeenCalledWith('m1', 'CREATED', {
            status: 'CREATED',
            titleId: 'tnew',
        });
    });

    it('createTitle que falha devolve a movimentação a PENDING', async () => {
        const { service, movements } = setup({ create: () => Promise.reject(new Error('fora')) });
        await expect(
            service.createTitle('c1', 'u1', 'm1', { partyId: 'p1', presetId: 'h1' }),
        ).rejects.toThrow('fora');
        expect(movements.resolve).toHaveBeenLastCalledWith(
            'm1',
            'CREATED',
            expect.objectContaining({ status: 'PENDING', titleId: null, entryId: null }),
        );
    });

    describe('saídas', () => {
        const out = () => record({ direction: 'OUT' });

        it('linkTitle de saída baixa título a pagar e recusa título a receber', async () => {
            const ok = setup({ found: out(), title: openTitle(10000, { type: 'EXPENSE' }) });
            await ok.service.linkTitle('c1', 'u1', 'm1', 't1');
            expect(ok.createEntry.execute).toHaveBeenCalledTimes(1);
            expect((ok.createEntry.execute.mock.calls[0] as unknown[])[2]).toMatchObject({
                description: 'Pagamento conciliado manualmente',
            });
            const wrong = setup({ found: out() });
            await rejects(
                wrong.service.linkTitle('c1', 'u1', 'm1', 't1'),
                ErrorCode.TITLE_NOT_FOUND,
            );
            expect(wrong.createEntry.execute).not.toHaveBeenCalled();
        });

        it('linkTitle de entrada recusa título a pagar', async () => {
            const { service, createEntry } = setup({
                title: openTitle(10000, { type: 'EXPENSE' }),
            });
            await rejects(service.linkTitle('c1', 'u1', 'm1', 't1'), ErrorCode.TITLE_NOT_FOUND);
            expect(createEntry.execute).not.toHaveBeenCalled();
        });

        it('createTitle de saída entrega ao criador a movimentação com o sentido de saída', async () => {
            const { service, titleCreator } = setup({ found: out() });
            await service.createTitle('c1', 'u1', 'm1', { partyId: 'p1', presetId: 'h1' });
            const [, passed] = titleCreator.createAndSettle.mock.calls[0] as unknown as [
                unknown,
                BankMovementRecord,
            ];
            expect(passed.direction).toBe('OUT');
        });
    });

    describe('registerFee', () => {
        const outgoing = () => record({ direction: 'OUT', kind: 'FEE' });

        it('lança a tarifa, marca JOURNALED e registra quem decidiu', async () => {
            const { service, movements, feeJournaler } = setup({ found: outgoing() });
            await service.registerFee('c1', 'u1', 'm1');
            expect(feeJournaler.journal).toHaveBeenCalledTimes(1);
            expect(movements.resolve).toHaveBeenCalledWith('m1', 'PENDING', {
                status: 'JOURNALED',
                resolvedById: 'u1',
            });
        });

        it('sem conta de tarifas recusa e não reserva a movimentação', async () => {
            const { service, movements, feeJournaler } = setup({
                found: outgoing(),
                feeAccountId: null,
            });
            await rejects(service.registerFee('c1', 'u1', 'm1'), ErrorCode.ASAAS_ACCOUNT_INVALID);
            expect(movements.resolve).not.toHaveBeenCalled();
            expect(feeJournaler.journal).not.toHaveBeenCalled();
        });

        it('entrada não vira tarifa', async () => {
            const { service, feeJournaler } = setup();
            await rejects(service.registerFee('c1', 'u1', 'm1'), ErrorCode.VALIDATION_ERROR);
            expect(feeJournaler.journal).not.toHaveBeenCalled();
        });

        it('fora de PENDING falha com BANK_MOVEMENT_NOT_PENDING sem lançar', async () => {
            const { service, feeJournaler } = setup({
                found: record({ direction: 'OUT', status: 'JOURNALED' }),
            });
            await rejects(
                service.registerFee('c1', 'u1', 'm1'),
                ErrorCode.BANK_MOVEMENT_NOT_PENDING,
            );
            expect(feeJournaler.journal).not.toHaveBeenCalled();
        });

        it('período fechado devolve a movimentação a PENDING e relança o erro', async () => {
            const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
            const { service, movements } = setup({
                found: outgoing(),
                journalFee: () => Promise.reject(error),
            });
            await expect(service.registerFee('c1', 'u1', 'm1')).rejects.toBe(error);
            expect(movements.resolve).toHaveBeenLastCalledWith('m1', 'JOURNALED', {
                status: 'PENDING',
                titleId: null,
                entryId: null,
                pendingReason: 'NO_MATCH',
                resolvedById: null,
            });
        });
    });

    describe('registerTransfer', () => {
        it('saída: D conta escolhida / C caixa; grava conta, lançamento e quem decidiu', async () => {
            const { service, movements, transferJournaler } = setup({
                found: record({ direction: 'OUT', description: 'PIX enviado' }),
            });
            await service.registerTransfer('c1', 'u1', 'm1', 'dest');
            expect(transferJournaler.journal).toHaveBeenCalledWith({
                companyId: 'c1',
                referenceId: 'm1',
                date: new Date('2026-12-01T00:00:00Z'),
                amount: 10000,
                description: 'PIX enviado',
                debitAccountId: 'dest',
                creditAccountId: 'cash1',
            });
            expect(movements.resolve).toHaveBeenNthCalledWith(1, 'm1', 'PENDING', {
                status: 'JOURNALED',
                transferAccountId: 'dest',
                resolvedById: 'u1',
            });
            expect(movements.resolve).toHaveBeenNthCalledWith(2, 'm1', 'JOURNALED', {
                status: 'JOURNALED',
                journalId: 'jt',
            });
        });

        it('entrada inverte: D caixa / C conta escolhida', async () => {
            const { service, transferJournaler } = setup();
            await service.registerTransfer('c1', 'u1', 'm1', 'dest');
            expect(transferJournaler.journal).toHaveBeenCalledWith(
                expect.objectContaining({
                    description: 'Transferência do banco',
                    debitAccountId: 'cash1',
                    creditAccountId: 'dest',
                }),
            );
        });

        it('a conta do próprio caixa é recusada sem reservar', async () => {
            const { service, movements, transferJournaler } = setup();
            await rejects(
                service.registerTransfer('c1', 'u1', 'm1', 'cash1'),
                ErrorCode.ASAAS_ACCOUNT_INVALID,
            );
            expect(movements.resolve).not.toHaveBeenCalled();
            expect(transferJournaler.journal).not.toHaveBeenCalled();
        });

        it('fora de PENDING falha com BANK_MOVEMENT_NOT_PENDING sem lançar', async () => {
            const { service, transferJournaler } = setup({
                found: record({ status: 'JOURNALED' }),
            });
            await rejects(
                service.registerTransfer('c1', 'u1', 'm1', 'dest'),
                ErrorCode.BANK_MOVEMENT_NOT_PENDING,
            );
            expect(transferJournaler.journal).not.toHaveBeenCalled();
        });

        it('falha do razão devolve a PENDING, apaga a conta escolhida e relança', async () => {
            const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
            const { service, movements } = setup({ journalTransfer: () => Promise.reject(error) });
            await expect(service.registerTransfer('c1', 'u1', 'm1', 'dest')).rejects.toBe(error);
            expect(movements.resolve).toHaveBeenLastCalledWith('m1', 'JOURNALED', {
                status: 'PENDING',
                titleId: null,
                entryId: null,
                pendingReason: 'NO_MATCH',
                transferAccountId: null,
                resolvedById: null,
            });
        });
    });
});
