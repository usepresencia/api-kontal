import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { TransferMatcher } from './transfer-matcher.service.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'cashA',
    feeAccountId: null,
};

const movement = (patch: Partial<BankMovementRecord> = {}): BankMovementRecord =>
    ({
        id: 'mIn',
        companyId: 'c1',
        connectionId: 'i1',
        direction: 'IN',
        kind: 'TRANSFER',
        status: 'RECEIVED',
        pendingReason: null,
        amount: 50000,
        occurredAt: new Date('2026-12-05T00:00:00Z'),
        description: '',
        ...patch,
    }) as BankMovementRecord;

const other = (patch: Partial<BankMovementRecord> = {}) =>
    movement({
        id: 'mOut',
        connectionId: 'i2',
        direction: 'OUT',
        status: 'PENDING',
        pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
        description: 'PIX para o outro banco',
        occurredAt: new Date('2026-12-04T00:00:00Z'),
        ...patch,
    });

function setup(
    options: {
        candidates?: BankMovementRecord[];
        resolved?: BankMovementRecord[];
        takeCandidate?: boolean;
        takeOwn?: boolean;
        journal?: () => Promise<{ journalId: string }>;
        otherIntegration?: { cashAccountId: string } | null;
    } = {},
) {
    const movements = {
        listResolvedTransferCandidates: vi.fn(() => Promise.resolve(options.resolved ?? [])),
        listOpenTransferCandidates: vi.fn(() => Promise.resolve(options.candidates ?? [])),
        resolve: vi.fn((id: string, _from: string, _patch: unknown) =>
            Promise.resolve(
                id === 'mOut' ? (options.takeCandidate ?? true) : (options.takeOwn ?? true),
            ),
        ),
    };
    const integrations = {
        findById: vi.fn(() =>
            Promise.resolve(
                options.otherIntegration === undefined
                    ? { cashAccountId: 'cashB' }
                    : options.otherIntegration,
            ),
        ),
    };
    const journaler = {
        journal: vi.fn(options.journal ?? (() => Promise.resolve({ journalId: 'j1' }))),
    };
    const matcher = new TransferMatcher(
        movements as never,
        integrations as never,
        journaler as never,
    );
    return { matcher, movements, integrations, journaler };
}

describe('TransferMatcher', () => {
    it('pede o sentido oposto, o valor e a janela de 2 dias, fora da própria conexão', async () => {
        const { matcher, movements } = setup();
        await matcher.match(connection, movement());
        expect(movements.listOpenTransferCandidates).toHaveBeenCalledWith('c1', 'i1', {
            direction: 'OUT',
            amount: 50000,
            from: new Date('2026-12-03T00:00:00Z'),
            to: new Date('2026-12-07T00:00:00Z'),
        });
    });

    it('sem candidato devolve NONE e não lança', async () => {
        const { matcher, journaler } = setup();
        expect(await matcher.match(connection, movement())).toEqual({ status: 'NONE' });
        expect(journaler.journal).not.toHaveBeenCalled();
    });

    it('dois candidatos iguais devolvem AMBIGUOUS sem reservar nem lançar', async () => {
        const { matcher, movements, journaler } = setup({
            candidates: [other(), other({ id: 'mOut2' })],
        });
        expect(await matcher.match(connection, movement())).toEqual({ status: 'AMBIGUOUS' });
        expect(movements.resolve).not.toHaveBeenCalled();
        expect(journaler.journal).not.toHaveBeenCalled();
    });

    it('entrada casada com a saída: um lançamento D caixa de entrada / C caixa de saída', async () => {
        const { matcher, movements, journaler } = setup({ candidates: [other()] });
        expect(await matcher.match(connection, movement())).toEqual({
            status: 'MATCHED',
            journalId: 'j1',
            counterpartId: 'mOut',
        });
        expect(journaler.journal).toHaveBeenCalledTimes(1);
        expect(journaler.journal).toHaveBeenCalledWith({
            companyId: 'c1',
            referenceId: 'mOut',
            date: new Date('2026-12-04T00:00:00Z'),
            amount: 50000,
            description: 'PIX para o outro banco',
            debitAccountId: 'cashA',
            creditAccountId: 'cashB',
        });
        expect(movements.resolve).toHaveBeenCalledWith('mOut', 'PENDING', {
            status: 'JOURNALED',
            transferAccountId: 'cashA',
        });
        expect(movements.resolve).toHaveBeenCalledWith('mIn', 'RECEIVED', {
            status: 'JOURNALED',
            transferAccountId: 'cashB',
        });
        for (const id of ['mIn', 'mOut'])
            expect(movements.resolve).toHaveBeenCalledWith(id, 'JOURNALED', {
                status: 'JOURNALED',
                journalId: 'j1',
            });
    });

    it('saída casada com a entrada inverte débito e crédito e referencia a própria saída', async () => {
        const { matcher, journaler } = setup({
            candidates: [other({ id: 'mOut', direction: 'IN', description: '' })],
        });
        await matcher.match(
            connection,
            movement({ id: 'mSelf', direction: 'OUT', description: 'Envio' }),
        );
        expect(journaler.journal).toHaveBeenCalledWith(
            expect.objectContaining({
                referenceId: 'mSelf',
                description: 'Envio',
                debitAccountId: 'cashB',
                creditAccountId: 'cashA',
            }),
        );
    });

    it('candidata pega por outra execução devolve NONE sem lançar', async () => {
        const { matcher, journaler } = setup({ candidates: [other()], takeCandidate: false });
        expect(await matcher.match(connection, movement())).toEqual({ status: 'NONE' });
        expect(journaler.journal).not.toHaveBeenCalled();
    });

    it('a própria ponta pega por outra execução devolve DUPLICATE e solta a candidata', async () => {
        const { matcher, movements, journaler } = setup({
            candidates: [other()],
            takeOwn: false,
        });
        expect(await matcher.match(connection, movement())).toEqual({ status: 'DUPLICATE' });
        expect(journaler.journal).not.toHaveBeenCalled();
        expect(movements.resolve).toHaveBeenLastCalledWith('mOut', 'JOURNALED', {
            status: 'PENDING',
            transferAccountId: null,
            journalId: null,
            pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
        });
    });

    it('falha do razão devolve a candidata a PENDING e a própria a RECEIVED, e relança', async () => {
        const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
        const { matcher, movements } = setup({
            candidates: [other()],
            journal: () => Promise.reject(error),
        });
        await expect(matcher.match(connection, movement())).rejects.toBe(error);
        expect(movements.resolve).toHaveBeenCalledWith('mOut', 'JOURNALED', {
            status: 'PENDING',
            transferAccountId: null,
            journalId: null,
            pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
        });
        expect(movements.resolve).toHaveBeenLastCalledWith('mIn', 'JOURNALED', {
            status: 'RECEIVED',
            transferAccountId: null,
            journalId: null,
        });
    });

    it('conexão da candidata que sumiu devolve NONE', async () => {
        const { matcher, movements } = setup({ candidates: [other()], otherIntegration: null });
        expect(await matcher.match(connection, movement())).toEqual({ status: 'NONE' });
        expect(movements.resolve).not.toHaveBeenCalled();
    });

    describe('ponta que chega depois de resolvida pelo dono', () => {
        const resolvedOut = (patch: Partial<BankMovementRecord> = {}) =>
            other({
                status: 'JOURNALED',
                pendingReason: null,
                journalId: 'jOld',
                transferAccountId: 'cashA',
                ...patch,
            });

        it('pede a candidata que aponta para o caixa desta conexão', async () => {
            const { matcher, movements } = setup();
            await matcher.match(connection, movement());
            expect(movements.listResolvedTransferCandidates).toHaveBeenCalledWith('c1', 'i1', {
                direction: 'OUT',
                amount: 50000,
                from: new Date('2026-12-03T00:00:00Z'),
                to: new Date('2026-12-07T00:00:00Z'),
                transferAccountId: 'cashA',
            });
        });

        it('liga-se ao lançamento existente sem lançar de novo', async () => {
            const { matcher, movements, journaler } = setup({ resolved: [resolvedOut()] });
            expect(await matcher.match(connection, movement())).toEqual({
                status: 'MATCHED',
                journalId: 'jOld',
                counterpartId: 'mOut',
            });
            expect(journaler.journal).not.toHaveBeenCalled();
            expect(movements.listOpenTransferCandidates).not.toHaveBeenCalled();
            expect(movements.resolve).toHaveBeenCalledTimes(1);
            expect(movements.resolve).toHaveBeenCalledWith('mIn', 'RECEIVED', {
                status: 'JOURNALED',
                journalId: 'jOld',
                transferAccountId: 'cashB',
            });
        });

        it('duas candidatas resolvidas viram AMBIGUOUS sem ligar nem lançar', async () => {
            const { matcher, movements, journaler } = setup({
                resolved: [resolvedOut(), resolvedOut({ id: 'mOut2', journalId: 'jOld2' })],
            });
            expect(await matcher.match(connection, movement())).toEqual({ status: 'AMBIGUOUS' });
            expect(movements.resolve).not.toHaveBeenCalled();
            expect(journaler.journal).not.toHaveBeenCalled();
        });

        it('a própria ponta pega por outra execução devolve DUPLICATE', async () => {
            const { matcher, journaler } = setup({ resolved: [resolvedOut()], takeOwn: false });
            expect(await matcher.match(connection, movement())).toEqual({ status: 'DUPLICATE' });
            expect(journaler.journal).not.toHaveBeenCalled();
        });

        it('sem resolvida cai na regra (a) com as pendentes', async () => {
            const { matcher, journaler } = setup({ candidates: [other()] });
            expect(await matcher.match(connection, movement())).toMatchObject({
                status: 'MATCHED',
                journalId: 'j1',
            });
            expect(journaler.journal).toHaveBeenCalledTimes(1);
        });
    });
});
