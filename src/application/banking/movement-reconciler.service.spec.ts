import type { TitleChargeRecord } from '@/domain/asaas/title-charge.repository.interface.js';
import type {
    BankConnectionRef,
    BankMovementRecord,
    NormalizedMovement,
} from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { MovementParker } from './movement-parker.service.js';
import { MovementReconciler } from './movement-reconciler.service.js';
import { TransferRouter } from './transfer-router.service.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'cash1',
    feeAccountId: null,
};

const movement = (patch: Partial<NormalizedMovement> = {}): NormalizedMovement => ({
    externalId: 'pay_1:received',
    direction: 'IN',
    kind: 'PAYMENT',
    amount: 10000,
    occurredAt: new Date('2026-11-17T00:00:00Z'),
    method: 'PIX',
    counterparty: { name: 'Maria', document: '52998224725' },
    description: 'Cobrança recebida',
    externalPaymentId: 'pay_1',
    ...patch,
});

const title = (id: string, remaining = 10000) => ({
    id,
    remaining,
    expirationDate: new Date('2026-11-20'),
    description: 'Mensalidade',
});

const suggestions = {
    titles: [
        { id: 't9', description: 'Mensalidade', remaining: 5000, expirationDate: '2026-11-20' },
    ],
    presets: [{ id: 'p1', name: 'Mensalidade', usedByPayer: true }],
    accounts: [],
};

/** Repositório de movimentações em memória, com a mesma troca condicional do real. */
function memoryMovements() {
    const rows = new Map<string, BankMovementRecord>();
    return {
        rows,
        record: vi.fn((conn: BankConnectionRef, input: NormalizedMovement) => {
            const key = `${conn.id}|${input.externalId}`;
            if (rows.has(key)) return Promise.resolve(null);
            const row: BankMovementRecord = {
                ...input,
                id: `m${rows.size + 1}`,
                companyId: conn.companyId,
                connectionId: conn.id,
                provider: conn.provider,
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
            rows.set(key, row);
            return Promise.resolve(row);
        }),
        findByPayment: vi.fn(),
        resolve: vi.fn(
            (
                id: string,
                from: BankMovementRecord['status'],
                patch: Partial<BankMovementRecord> & { status: BankMovementRecord['status'] },
            ) => {
                const row = [...rows.values()].find(item => item.id === id)!;
                if (row.status !== from) return Promise.resolve(false);
                Object.assign(row, {
                    status: patch.status,
                    pendingReason: patch.pendingReason ?? null,
                    ...(patch.titleId === undefined ? {} : { titleId: patch.titleId }),
                    ...(patch.entryId === undefined ? {} : { entryId: patch.entryId }),
                    ...(patch.journalId === undefined ? {} : { journalId: patch.journalId }),
                    ...(patch.transferAccountId === undefined
                        ? {}
                        : { transferAccountId: patch.transferAccountId }),
                    ...(patch.suggestions === undefined ? {} : { suggestions: patch.suggestions }),
                });
                return Promise.resolve(true);
            },
        ),
    };
}

function setup(
    options: {
        charge?: Partial<TitleChargeRecord> | null;
        hasParty?: boolean;
        defaultPresetId?: string | null;
        titles?: ReturnType<typeof title>[];
        createEntry?: () => Promise<unknown>;
        createAndSettle?: () => Promise<{ titleId: string }>;
        journalFee?: () => Promise<{ journalId: string }>;
        transferMatch?: () => Promise<unknown>;
    } = {},
) {
    const movements = memoryMovements();
    const charges = {
        findByPayment: vi.fn().mockResolvedValue(options.charge ?? null),
    };
    const match = {
        findParty: vi
            .fn()
            .mockResolvedValue(
                options.hasParty === false
                    ? null
                    : { id: 'party1', defaultPresetId: options.defaultPresetId ?? null },
            ),
        openTitlesByDocument: vi.fn().mockResolvedValue(options.titles ?? []),
        companyDocument: vi.fn().mockResolvedValue('45723174000110'),
    };
    const createEntry = { execute: vi.fn(options.createEntry ?? (() => Promise.resolve({}))) };
    const titleCreator = {
        createAndSettle: vi.fn(
            options.createAndSettle ?? (() => Promise.resolve({ titleId: 'tnew' })),
        ),
    };
    const suggester = { suggest: vi.fn().mockResolvedValue(suggestions) };
    const notifier = { notify: vi.fn(() => Promise.resolve()) };
    const feeJournaler = {
        journal: vi.fn(options.journalFee ?? (() => Promise.resolve({ journalId: 'j1' }))),
    };
    const transferMatcher = {
        match: vi.fn(options.transferMatch ?? (() => Promise.resolve({ status: 'NONE' }))),
    };
    const parker = new MovementParker(movements as never, suggester as never, notifier as never);
    const transfers = new TransferRouter(match as never, transferMatcher as never, parker);
    const reconciler = new MovementReconciler(
        movements as never,
        charges as never,
        match as never,
        createEntry as never,
        titleCreator as never,
        feeJournaler as never,
        parker,
        transfers,
    );
    return {
        reconciler,
        movements,
        charges,
        match,
        createEntry,
        titleCreator,
        suggester,
        notifier,
        feeJournaler,
        transferMatcher,
    };
}

const only = (movements: ReturnType<typeof memoryMovements>) => [...movements.rows.values()][0];

describe('MovementReconciler', () => {
    it('chegada repetida devolve DUPLICATE e não lança', async () => {
        const { reconciler, createEntry } = setup({ titles: [title('t1')] });
        await reconciler.reconcile(connection, movement());
        createEntry.execute.mockClear();
        expect(await reconciler.reconcile(connection, movement())).toEqual({ status: 'DUPLICATE' });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('tipo sem tratamento fica PENDING/UNSUPPORTED_KIND', async () => {
        const { reconciler, movements, createEntry } = setup();
        await reconciler.reconcile(connection, movement({ kind: 'OTHER' }));
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'UNSUPPORTED_KIND',
        });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('estorno fica PENDING/REFUND e nunca lança', async () => {
        const { reconciler, movements, createEntry, titleCreator, feeJournaler } = setup();
        await reconciler.reconcile(connection, movement({ kind: 'REFUND', direction: 'OUT' }));
        expect(only(movements)).toMatchObject({ status: 'PENDING', pendingReason: 'REFUND' });
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(titleCreator.createAndSettle).not.toHaveBeenCalled();
        expect(feeJournaler.journal).not.toHaveBeenCalled();
    });

    describe('transferências', () => {
        const ownCompany = { name: 'Empresa', document: '45723174000110' };

        it.each([
            ['entrada TRANSFER', { kind: 'TRANSFER' as const, direction: 'IN' as const }],
            ['saída TRANSFER', { kind: 'TRANSFER' as const, direction: 'OUT' as const }],
            [
                'saída para o CNPJ da própria empresa',
                { kind: 'PAYMENT' as const, direction: 'OUT' as const, counterparty: ownCompany },
            ],
        ])('%s fica PENDING/TRANSFER_ACCOUNT_NEEDED com contas sugeridas', async (_n, patch) => {
            const { reconciler, movements, suggester, notifier, createEntry, titleCreator } =
                setup();
            await reconciler.reconcile(connection, movement(patch));
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
            });
            expect(suggester.suggest.mock.calls[0][0]).toMatchObject({ transferFor: connection });
            expect(notifier.notify).toHaveBeenCalledTimes(1);
            expect(createEntry.execute).not.toHaveBeenCalled();
            expect(titleCreator.createAndSettle).not.toHaveBeenCalled();
        });

        it('com a ponta oposta casada fica JOURNALED sem pendência nem aviso', async () => {
            const { reconciler, movements, transferMatcher, notifier } = setup({
                transferMatch: () =>
                    Promise.resolve({ status: 'MATCHED', journalId: 'j1', counterpartId: 'm9' }),
            });
            const result = await reconciler.reconcile(
                connection,
                movement({ kind: 'TRANSFER', direction: 'IN' }),
            );
            expect(result).toEqual({ status: 'JOURNALED', movementId: 'm1' });
            expect(transferMatcher.match).toHaveBeenCalledWith(
                connection,
                expect.objectContaining({ id: 'm1' }),
            );
            expect(notifier.notify).not.toHaveBeenCalled();
            expect(only(movements).status).toBe('RECEIVED');
        });

        it('duas pontas possíveis ficam PENDING/AMBIGUOUS com contas sugeridas', async () => {
            const { reconciler, movements, suggester } = setup({
                transferMatch: () => Promise.resolve({ status: 'AMBIGUOUS' }),
            });
            await reconciler.reconcile(connection, movement({ kind: 'TRANSFER' }));
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'AMBIGUOUS',
            });
            expect(suggester.suggest.mock.calls[0][0]).toMatchObject({ transferFor: connection });
        });

        it('outra execução ter pego a ponta devolve DUPLICATE sem pendência', async () => {
            const { reconciler, notifier } = setup({
                transferMatch: () => Promise.resolve({ status: 'DUPLICATE' }),
            });
            const result = await reconciler.reconcile(connection, movement({ kind: 'TRANSFER' }));
            expect(result).toEqual({ status: 'DUPLICATE' });
            expect(notifier.notify).not.toHaveBeenCalled();
        });

        it('bloqueio do razão no casamento deixa a ponta PENDING com o motivo', async () => {
            const { reconciler, movements } = setup({
                transferMatch: () =>
                    Promise.reject(new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado')),
            });
            const result = await reconciler.reconcile(connection, movement({ kind: 'TRANSFER' }));
            expect(result).toMatchObject({ status: 'PENDING' });
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'PERIOD_CLOSED',
            });
        });

        it('erro inesperado no casamento deixa SETTLEMENT_BLOCKED e relança', async () => {
            const { reconciler, movements } = setup({
                transferMatch: () => Promise.reject(new Error('banco fora')),
            });
            await expect(
                reconciler.reconcile(connection, movement({ kind: 'TRANSFER' })),
            ).rejects.toThrow('banco fora');
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'SETTLEMENT_BLOCKED',
            });
        });

        it('saída para o CNPJ de outra empresa segue o fluxo de pagamento', async () => {
            const { reconciler, movements } = setup({ hasParty: false });
            await reconciler.reconcile(
                connection,
                movement({
                    direction: 'OUT',
                    counterparty: { name: 'Outra', document: '99888777000166' },
                }),
            );
            expect(only(movements)).toMatchObject({ pendingReason: 'PAYER_UNKNOWN' });
        });

        it('entrada de pagamento com o CNPJ da própria empresa não é transferência', async () => {
            const { reconciler, movements } = setup({ hasParty: false });
            await reconciler.reconcile(connection, movement({ counterparty: ownCompany }));
            expect(only(movements)).toMatchObject({ pendingReason: 'PAYER_UNKNOWN' });
        });
    });

    it('cobrança do Kontal já baixada liga-se ao lançamento existente, sem novo lançamento', async () => {
        const { reconciler, movements, createEntry, charges } = setup({
            charge: { titleId: 'tc', settledEntryId: 'e9' },
        });
        const result = await reconciler.reconcile(connection, movement());
        expect(charges.findByPayment).toHaveBeenCalledWith('i1', 'pay_1');
        expect(result).toMatchObject({ status: 'CONCILIATED' });
        expect(only(movements)).toMatchObject({
            status: 'CONCILIATED',
            titleId: 'tc',
            entryId: 'e9',
        });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('cobrança do Kontal ainda sem baixa fica RECEIVED, a baixa por cobrança a liga depois', async () => {
        const { reconciler, movements, createEntry } = setup({
            charge: { titleId: 'tc', settledEntryId: null },
        });
        expect(await reconciler.reconcile(connection, movement())).toMatchObject({
            status: 'RECEIVED',
        });
        expect(only(movements).status).toBe('RECEIVED');
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('pagador sem documento fica PENDING/PAYER_UNKNOWN', async () => {
        const { reconciler, movements } = setup();
        await reconciler.reconcile(
            connection,
            movement({ counterparty: { name: 'Maria', document: null } }),
        );
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'PAYER_UNKNOWN',
        });
    });

    it('documento que não existe no Kontal fica PENDING/PAYER_UNKNOWN', async () => {
        const { reconciler, movements } = setup({ hasParty: false });
        await reconciler.reconcile(connection, movement());
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'PAYER_UNKNOWN',
        });
    });

    it('um único título aberto com o mesmo saldo é baixado e a movimentação fica CONCILIATED', async () => {
        const { reconciler, movements, createEntry, match } = setup({
            titles: [title('t1'), title('t2', 5000)],
        });
        const result = await reconciler.reconcile(connection, movement());
        expect(match.openTitlesByDocument).toHaveBeenCalledWith('c1', '52998224725', 'INCOME');
        expect(createEntry.execute).toHaveBeenCalledTimes(1);
        const [companyId, titleId, input] = createEntry.execute.mock.calls[0] as unknown as [
            string,
            string,
            Record<string, unknown>,
        ];
        expect([companyId, titleId]).toEqual(['c1', 't1']);
        expect(input).toMatchObject({
            billingAccountId: 'cash1',
            principal: 10000,
            paidAt: new Date('2026-11-17T00:00:00Z'),
            paymentMethod: 'PIX',
            source: 'ASAAS',
        });
        const row = only(movements);
        expect(row).toMatchObject({ status: 'CONCILIATED', titleId: 't1' });
        expect(row.entryId).toBe(input.entryId);
        expect(result).toEqual({ status: 'CONCILIATED', movementId: row.id });
    });

    it('dois títulos com o mesmo saldo ficam PENDING/AMBIGUOUS e nada é baixado', async () => {
        const { reconciler, movements, createEntry } = setup({
            titles: [title('t1'), title('t2')],
        });
        await reconciler.reconcile(connection, movement());
        expect(only(movements)).toMatchObject({ status: 'PENDING', pendingReason: 'AMBIGUOUS' });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('nenhum título com esse saldo fica PENDING/NO_MATCH', async () => {
        const { reconciler, movements } = setup({ titles: [title('t1', 5000)] });
        await reconciler.reconcile(connection, movement());
        expect(only(movements)).toMatchObject({ status: 'PENDING', pendingReason: 'NO_MATCH' });
    });

    it('meio de pagamento desconhecido não baixa: PENDING/SETTLEMENT_BLOCKED', async () => {
        const { reconciler, movements, createEntry } = setup({ titles: [title('t1')] });
        await reconciler.reconcile(connection, movement({ method: null }));
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'SETTLEMENT_BLOCKED',
        });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('período fechado fica PENDING/PERIOD_CLOSED e a reserva do título é desfeita', async () => {
        const { reconciler, movements } = setup({
            titles: [title('t1')],
            createEntry: () =>
                Promise.reject(new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado')),
        });
        await reconciler.reconcile(connection, movement());
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'PERIOD_CLOSED',
            titleId: null,
            entryId: null,
        });
    });

    it('outro bloqueio do razão fica PENDING/SETTLEMENT_BLOCKED', async () => {
        const { reconciler, movements } = setup({
            titles: [title('t1')],
            createEntry: () =>
                Promise.reject(new DomainError(ErrorCode.TITLE_NOT_OPEN, 'Já baixado')),
        });
        await reconciler.reconcile(connection, movement());
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'SETTLEMENT_BLOCKED',
        });
    });

    it('erro inesperado deixa a movimentação PENDING/SETTLEMENT_BLOCKED, visível, e propaga', async () => {
        const { reconciler, movements } = setup({
            titles: [title('t1')],
            createEntry: () => Promise.reject(new Error('banco fora')),
        });
        await expect(reconciler.reconcile(connection, movement())).rejects.toThrow('banco fora');
        expect(only(movements)).toMatchObject({
            status: 'PENDING',
            pendingReason: 'SETTLEMENT_BLOCKED',
            titleId: null,
            entryId: null,
        });
    });

    it('NO_MATCH guarda as sugestões do pagador', async () => {
        const { reconciler, movements, suggester } = setup({ titles: [title('t1', 5000)] });
        await reconciler.reconcile(connection, movement());
        expect(suggester.suggest).toHaveBeenCalledWith({
            companyId: 'c1',
            document: '52998224725',
            amount: 10000,
            type: 'INCOME',
        });
        expect(only(movements).suggestions).toEqual(suggestions);
    });

    it('estorno não calcula sugestões', async () => {
        const { reconciler, suggester } = setup();
        await reconciler.reconcile(connection, movement({ kind: 'REFUND', direction: 'OUT' }));
        expect(suggester.suggest).not.toHaveBeenCalled();
    });

    describe('pagador sem título aberto', () => {
        it('cria o título pelo histórico padrão do pagador e fica CREATED', async () => {
            const { reconciler, movements, titleCreator } = setup({ defaultPresetId: 'p1' });
            const result = await reconciler.reconcile(connection, movement());
            expect(titleCreator.createAndSettle).toHaveBeenCalledTimes(1);
            const [, , party, method, entryId] = titleCreator.createAndSettle.mock
                .calls[0] as unknown as [unknown, unknown, unknown, unknown, string];
            expect(party).toEqual({ id: 'party1', presetId: 'p1' });
            expect(method).toBe('PIX');
            const row = only(movements);
            expect(row).toMatchObject({ status: 'CREATED', titleId: 'tnew', entryId });
            expect(result).toEqual({ status: 'CREATED', movementId: row.id });
        });

        it('sem histórico padrão fica PENDING/NO_DEFAULT_PRESET com sugestões', async () => {
            const { reconciler, movements, titleCreator } = setup({ defaultPresetId: null });
            await reconciler.reconcile(connection, movement());
            expect(titleCreator.createAndSettle).not.toHaveBeenCalled();
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'NO_DEFAULT_PRESET',
                suggestions,
            });
        });

        it('meio de pagamento desconhecido não cria: PENDING/SETTLEMENT_BLOCKED', async () => {
            const { reconciler, movements, titleCreator } = setup({ defaultPresetId: 'p1' });
            await reconciler.reconcile(connection, movement({ method: null }));
            expect(titleCreator.createAndSettle).not.toHaveBeenCalled();
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'SETTLEMENT_BLOCKED',
            });
        });

        it('período fechado na baixa devolve a PENDING/PERIOD_CLOSED e limpa título e lançamento', async () => {
            const { reconciler, movements } = setup({
                defaultPresetId: 'p1',
                createAndSettle: () =>
                    Promise.reject(new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado')),
            });
            await reconciler.reconcile(connection, movement());
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'PERIOD_CLOSED',
                titleId: null,
                entryId: null,
            });
        });

        it('erro inesperado devolve a PENDING/SETTLEMENT_BLOCKED e propaga', async () => {
            const { reconciler, movements } = setup({
                defaultPresetId: 'p1',
                createAndSettle: () => Promise.reject(new Error('banco fora')),
            });
            await expect(reconciler.reconcile(connection, movement())).rejects.toThrow(
                'banco fora',
            );
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'SETTLEMENT_BLOCKED',
            });
        });
    });

    describe('aviso ao dono', () => {
        it('movimentação que fica PENDING avisa uma vez com o motivo', async () => {
            const { reconciler, notifier } = setup({ titles: [title('t1', 5000)] });
            await reconciler.reconcile(connection, movement());
            expect(notifier.notify).toHaveBeenCalledTimes(1);
            expect(notifier.notify).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'PENDING', pendingReason: 'NO_MATCH' }),
            );
        });

        it('tarifa e devolução do razão também avisam', async () => {
            const fee = setup();
            await fee.reconciler.reconcile(connection, movement({ kind: 'FEE', direction: 'OUT' }));
            expect(fee.notifier.notify).toHaveBeenCalledTimes(1);
            const closed = setup({
                titles: [title('t1')],
                createEntry: () =>
                    Promise.reject(new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado')),
            });
            await closed.reconciler.reconcile(connection, movement());
            expect(closed.notifier.notify).toHaveBeenCalledWith(
                expect.objectContaining({ pendingReason: 'PERIOD_CLOSED' }),
            );
        });

        it('DUPLICATE, CONCILIATED, CREATED e RECEIVED não avisam', async () => {
            const conciliated = setup({ titles: [title('t1')] });
            await conciliated.reconciler.reconcile(connection, movement());
            await conciliated.reconciler.reconcile(connection, movement());
            const created = setup({ defaultPresetId: 'p1' });
            await created.reconciler.reconcile(connection, movement());
            const waiting = setup({ charge: { titleId: 'tc', settledEntryId: null } });
            await waiting.reconciler.reconcile(connection, movement());
            for (const { notifier } of [conciliated, created, waiting])
                expect(notifier.notify).not.toHaveBeenCalled();
        });
    });

    describe('saídas a terceiros', () => {
        const out = (patch: Partial<NormalizedMovement> = {}) =>
            movement({
                externalId: 'ftn_out',
                direction: 'OUT',
                externalPaymentId: null,
                counterparty: { name: 'Fornecedor', document: '11222333000181' },
                ...patch,
            });

        it('procura o fornecedor e os títulos a pagar, sem consultar cobrança do Kontal', async () => {
            const { reconciler, match, charges } = setup({ titles: [title('t1')] });
            await reconciler.reconcile(connection, out());
            expect(match.findParty).toHaveBeenCalledWith('c1', '11222333000181', 'EXPENSE');
            expect(match.openTitlesByDocument).toHaveBeenCalledWith(
                'c1',
                '11222333000181',
                'EXPENSE',
            );
            expect(charges.findByPayment).not.toHaveBeenCalled();
        });

        it('título a pagar de saldo igual é baixado e fica CONCILIATED', async () => {
            const { reconciler, movements, createEntry } = setup({ titles: [title('t1')] });
            await reconciler.reconcile(connection, out());
            expect(createEntry.execute.mock.calls[0] as unknown[]).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        description: 'Pagamento conciliado pelo extrato',
                        source: 'ASAAS',
                    }),
                ]),
            );
            expect(only(movements)).toMatchObject({ status: 'CONCILIATED', titleId: 't1' });
        });

        it('fornecedor sem título e com histórico ganha título criado: CREATED', async () => {
            const { reconciler, movements, titleCreator } = setup({ defaultPresetId: 'p1' });
            await reconciler.reconcile(connection, out());
            expect(titleCreator.createAndSettle).toHaveBeenCalledTimes(1);
            expect(only(movements)).toMatchObject({ status: 'CREATED', titleId: 'tnew' });
        });

        it('contraparte que não é fornecedor ou sem documento fica PAYER_UNKNOWN', async () => {
            const unknown = setup({ hasParty: false });
            await unknown.reconciler.reconcile(connection, out());
            expect(only(unknown.movements)).toMatchObject({ pendingReason: 'PAYER_UNKNOWN' });
            const masked = setup();
            await masked.reconciler.reconcile(
                connection,
                out({ counterparty: { name: 'Fulano', document: null } }),
            );
            expect(only(masked.movements)).toMatchObject({ pendingReason: 'PAYER_UNKNOWN' });
        });

        it('dois títulos a pagar iguais ficam AMBIGUOUS e as sugestões usam o tipo a pagar', async () => {
            const { reconciler, movements, createEntry, suggester } = setup({
                titles: [title('t1'), title('t2')],
            });
            await reconciler.reconcile(connection, out());
            expect(only(movements)).toMatchObject({ pendingReason: 'AMBIGUOUS' });
            expect(createEntry.execute).not.toHaveBeenCalled();
            expect(suggester.suggest).toHaveBeenCalledWith({
                companyId: 'c1',
                document: '11222333000181',
                amount: 10000,
                type: 'EXPENSE',
            });
        });
    });

    describe('tarifas', () => {
        const feeConnection = { ...connection, feeAccountId: 'fee1' };
        const fee = (patch: Partial<NormalizedMovement> = {}) =>
            movement({
                externalId: 'ftn_fee',
                kind: 'FEE',
                direction: 'OUT',
                amount: 199,
                method: null,
                externalPaymentId: 'pay_1',
                ...patch,
            });

        it('com conta de tarifas lança o lançamento direto e fica JOURNALED, sem aviso', async () => {
            const { reconciler, movements, feeJournaler, notifier, createEntry } = setup();
            const result = await reconciler.reconcile(feeConnection, fee());
            expect(feeJournaler.journal).toHaveBeenCalledTimes(1);
            expect((feeJournaler.journal.mock.calls[0] as unknown[])[0]).toBe(feeConnection);
            expect(only(movements)).toMatchObject({ status: 'JOURNALED', pendingReason: null });
            expect(result).toEqual({ status: 'JOURNALED', movementId: only(movements).id });
            expect(notifier.notify).not.toHaveBeenCalled();
            expect(createEntry.execute).not.toHaveBeenCalled();
        });

        it('desconto de tarifa (entrada) também é lançado direto e fica JOURNALED', async () => {
            const { reconciler, movements, feeJournaler } = setup();
            await reconciler.reconcile(feeConnection, fee({ direction: 'IN' }));
            expect(feeJournaler.journal).toHaveBeenCalledTimes(1);
            expect(only(movements)).toMatchObject({ status: 'JOURNALED', direction: 'IN' });
        });

        it('sem conta de tarifas fica PENDING/FEE_ACCOUNT_MISSING e avisa o dono', async () => {
            const { reconciler, movements, feeJournaler, notifier } = setup();
            await reconciler.reconcile(connection, fee());
            expect(feeJournaler.journal).not.toHaveBeenCalled();
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'FEE_ACCOUNT_MISSING',
            });
            expect(notifier.notify).toHaveBeenCalledTimes(1);
        });

        it('período fechado ou outro bloqueio deixa PENDING com o motivo', async () => {
            const closed = setup({
                journalFee: () =>
                    Promise.reject(new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado')),
            });
            await closed.reconciler.reconcile(feeConnection, fee());
            expect(only(closed.movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'PERIOD_CLOSED',
            });
            const blocked = setup({
                journalFee: () =>
                    Promise.reject(
                        new DomainError(ErrorCode.MANUAL_ENTRY_ACCOUNT_INVALID, 'Conta inválida'),
                    ),
            });
            await blocked.reconciler.reconcile(feeConnection, fee());
            expect(only(blocked.movements)).toMatchObject({
                pendingReason: 'SETTLEMENT_BLOCKED',
            });
        });

        it('erro inesperado deixa a tarifa PENDING/SETTLEMENT_BLOCKED e propaga', async () => {
            const { reconciler, movements } = setup({
                journalFee: () => Promise.reject(new Error('banco fora')),
            });
            await expect(reconciler.reconcile(feeConnection, fee())).rejects.toThrow('banco fora');
            expect(only(movements)).toMatchObject({
                status: 'PENDING',
                pendingReason: 'SETTLEMENT_BLOCKED',
            });
        });
    });

    describe('retry', () => {
        const feeConnection = { ...connection, feeAccountId: 'fee1' };
        const parkedFee = async (
            reconciler: MovementReconciler,
            movements: ReturnType<typeof memoryMovements>,
        ) => {
            await reconciler.reconcile(
                connection,
                movement({
                    externalId: 'ftn_fee',
                    kind: 'FEE',
                    direction: 'OUT',
                    amount: 199,
                    method: null,
                }),
            );
            return only(movements);
        };

        it('devolve a tarifa pendente a RECEIVED e a passa de novo pelo motor: JOURNALED', async () => {
            const { reconciler, movements, feeJournaler } = setup();
            const parked = await parkedFee(reconciler, movements);
            expect(parked).toMatchObject({
                status: 'PENDING',
                pendingReason: 'FEE_ACCOUNT_MISSING',
            });
            const result = await reconciler.retry({ ...feeConnection }, { ...parked });
            expect(result).toEqual({ status: 'JOURNALED', movementId: parked.id });
            expect(feeJournaler.journal).toHaveBeenCalledTimes(1);
            expect(only(movements)).toMatchObject({ status: 'JOURNALED', pendingReason: null });
        });

        it('se outra execução já pegou a movimentação devolve DUPLICATE sem lançar', async () => {
            const { reconciler, movements, feeJournaler } = setup();
            const parked = await parkedFee(reconciler, movements);
            await reconciler.retry(feeConnection, { ...parked });
            expect(await reconciler.retry(feeConnection, { ...parked })).toEqual({
                status: 'DUPLICATE',
            });
            expect(feeJournaler.journal).toHaveBeenCalledTimes(1);
        });

        it('sem conta de tarifas continua PENDING/FEE_ACCOUNT_MISSING', async () => {
            const { reconciler, movements } = setup();
            const parked = await parkedFee(reconciler, movements);
            const result = await reconciler.retry(connection, { ...parked });
            expect(result).toMatchObject({ status: 'PENDING' });
            expect(only(movements)).toMatchObject({ pendingReason: 'FEE_ACCOUNT_MISSING' });
        });
    });
});
