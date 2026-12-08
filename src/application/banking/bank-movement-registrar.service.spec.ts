import type { BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { BankMovementRegistrar } from './bank-movement-registrar.service.js';
import { MovementDecisionReserver } from './movement-decision-reserver.service.js';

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

function setup(
    options: {
        found?: BankMovementRecord | null;
        journalFee?: () => Promise<{ journalId: string }>;
        feeAccountId?: string | null;
        journalTransfer?: () => Promise<{ journalId: string }>;
    } = {},
) {
    const movements = {
        findById: vi.fn((_c: string, _i: string) =>
            Promise.resolve(options.found === undefined ? record() : options.found),
        ),
        resolve: vi.fn((..._args: unknown[]) => Promise.resolve(true)),
    };
    const connections = {
        findById: vi.fn(() =>
            Promise.resolve({
                id: 'i1',
                companyId: 'c1',
                cashAccountId: 'cash1',
                feeAccountId: options.feeAccountId === undefined ? 'fee1' : options.feeAccountId,
            }),
        ),
    };
    const feeJournaler = {
        journal: vi.fn(options.journalFee ?? (() => Promise.resolve({ journalId: 'j1' }))),
    };
    const transferJournaler = {
        journal: vi.fn(options.journalTransfer ?? (() => Promise.resolve({ journalId: 'jt' }))),
    };
    const reserver = new MovementDecisionReserver(movements as never, connections as never);
    const service = new BankMovementRegistrar(
        movements as never,
        reserver,
        feeJournaler as never,
        transferJournaler as never,
    );
    return { service, movements, feeJournaler, transferJournaler };
}

const rejects = (promise: Promise<unknown>, code: string) =>
    expect(promise).rejects.toMatchObject({ code });

describe('BankMovementRegistrar', () => {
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
            await rejects(service.registerFee('c1', 'u1', 'm1'), ErrorCode.BANK_ACCOUNT_INVALID);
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
                ErrorCode.BANK_ACCOUNT_INVALID,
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
