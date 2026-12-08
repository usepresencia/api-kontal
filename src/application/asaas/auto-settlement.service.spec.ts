import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { IPendingSettlementRepository } from '@/domain/asaas/pending-settlement.repository.interface.js';
import type {
    ITitleChargeRepository,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import type { IEntryReadRepository } from '@/domain/repositories/entry-read.repository.interface.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { SettlementChecker } from './settlement-checker.service.js';
import { SettlementParker } from './settlement-parker.service.js';
import { AutoSettlementService } from './auto-settlement.service.js';

const COMPANY = 'company-1';

const payment = (overrides: Partial<AsaasPayment> = {}): AsaasPayment => ({
    id: 'pay_1',
    customerId: 'cus_1',
    status: 'RECEIVED',
    billingType: 'PIX',
    originalValue: 1000,
    value: 1032.5,
    interestValue: 32.5,
    fineValue: 0,
    discountValue: 0,
    dueDate: '2026-11-10',
    paymentDate: '2026-11-14',
    invoiceUrl: 'https://www.asaas.com/i/1',
    externalReference: 'title-1',
    ...overrides,
});

const baseCharge = (overrides: Partial<TitleChargeRecord> = {}): TitleChargeRecord => ({
    id: 'charge-1',
    companyId: COMPANY,
    titleId: 'title-1',
    integrationId: 'integration-1',
    asaasPaymentId: 'pay_1',
    asaasCustomerId: 'cus_1',
    publicToken: 'token',
    methods: ['PIX'],
    billingType: 'PIX',
    status: 'PENDING',
    amount: 1000,
    invoiceUrl: 'x',
    outdated: false,
    lastError: null,
    settledEntryId: null,
    paidMethod: null,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
});

function setup(
    options: {
        charge?: Partial<TitleChargeRecord>;
        titleStatus?: string;
        accounts?: Record<string, string | null>;
        entryExists?: boolean;
        claimResult?: boolean;
        movement?: { id: string; status: string } | null;
        linkFails?: boolean;
    } = {},
) {
    let charge = baseCharge(options.charge);
    const charges = {
        findById: vi.fn(async () => charge),
        update: vi.fn(async (_id: string, patch) => (charge = { ...charge, ...patch })),
        claimSettlement: vi.fn(
            async (_id: string, expected: string | null, entryId: string | null) => {
                if (options.claimResult === false) return false;
                if (charge.settledEntryId !== expected) return false;
                charge = { ...charge, settledEntryId: entryId };
                return true;
            },
        ),
    } as unknown as ITitleChargeRepository;
    const pending = {
        openOrUpdate: vi.fn(async input => ({
            record: { id: 'pending-1', ...input },
            created: true,
        })),
        resolveByCharge: vi.fn(),
        markNotified: vi.fn(),
        findById: vi.fn(),
        listOpen: vi.fn(),
        listDueForReminder: vi.fn(),
        resolveById: vi.fn(),
    } as unknown as IPendingSettlementRepository;
    const integrations = {
        find: vi.fn(
            async () => ({ id: 'integration-1', cashAccountId: 'cash' }) as AsaasIntegrationRecord,
        ),
    } as unknown as AsaasIntegrationService;
    const titles = {
        find: vi.fn(async () => ({
            title: { id: 'title-1', status: options.titleStatus ?? 'OPEN', presetId: 'preset-1' },
        })),
    } as unknown as ITitleReadRepository;
    const presets = {
        findById: vi.fn(async () => ({
            preset: {
                accounts: {
                    interestIncome: 'interest',
                    discountGranted: 'discount',
                    ...options.accounts,
                },
            },
        })),
    } as unknown as IPresetRepository;
    const entries = {
        find: vi.fn(async () => (options.entryExists ? { entry: {} } : null)),
    } as unknown as IEntryReadRepository;
    const createEntry = { execute: vi.fn(async () => ({})) };
    const notifier = { notify: vi.fn(async () => undefined) };
    const movements = {
        findByPayment: vi.fn(async () => options.movement ?? null),
        resolve: vi.fn(async () => {
            if (options.linkFails) throw new Error('banco fora');
            return true;
        }),
        record: vi.fn(),
    };
    const service = new AutoSettlementService(
        charges,
        integrations,
        entries,
        createEntry as never,
        new SettlementChecker(titles, presets),
        new SettlementParker(charges, pending, notifier as never),
        movements as never,
    );
    return { service, charges, pending, createEntry, notifier, movements, current: () => charge };
}

describe('AutoSettlementService.settle', () => {
    it('baixa o pagamento no valor principal e nos juros, com o meio usado e a conta do Asaas', async () => {
        const { service, createEntry, charges, current } = setup();
        const result = await service.settle('charge-1', payment());
        expect(result).toMatchObject({ result: 'SETTLED', entryId: expect.any(String) });
        expect(createEntry.execute).toHaveBeenCalledWith(
            COMPANY,
            'title-1',
            expect.objectContaining({
                billingAccountId: 'cash',
                principal: 100000,
                interest: 3250,
                fine: 0,
                discount: 0,
                paidAt: new Date('2026-11-14T00:00:00.000Z'),
                paymentMethod: 'PIX',
                source: 'ASAAS',
                entryId: (result as { entryId: string }).entryId,
            }),
        );
        expect(current()).toMatchObject({ status: 'RECEIVED', paidMethod: 'PIX' });
        expect(current().settledEntryId).toBe((result as { entryId: string }).entryId);
        expect(charges.claimSettlement).toHaveBeenCalledTimes(1);
    });

    it('o meio realmente usado vence o meio da cobrança', async () => {
        const { service, createEntry } = setup({ charge: { billingType: 'BOLETO' } });
        await service.settle('charge-1', payment({ billingType: 'PIX' }));
        expect(createEntry.execute).toHaveBeenCalledWith(
            COMPANY,
            'title-1',
            expect.objectContaining({ paymentMethod: 'PIX' }),
        );
    });

    it('a segunda vez não baixa de novo quando o lançamento existe', async () => {
        const { service, createEntry } = setup({
            charge: { settledEntryId: 'entry-ja-criada' },
            entryExists: true,
        });
        await expect(service.settle('charge-1', payment())).resolves.toEqual({ result: 'ALREADY' });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('um claim órfão, sem lançamento, é retomado e a baixa acontece', async () => {
        const { service, createEntry, current } = setup({
            charge: { settledEntryId: 'entry-que-nao-existe' },
            entryExists: false,
        });
        const result = await service.settle('charge-1', payment());
        expect(result.result).toBe('SETTLED');
        expect(createEntry.execute).toHaveBeenCalledTimes(1);
        expect(current().settledEntryId).not.toBe('entry-que-nao-existe');
    });

    it('um claim recente, com a baixa ainda em andamento, não é tomado por outro processo', async () => {
        const { service, createEntry, charges } = setup({
            charge: { settledEntryId: 'entry-em-andamento', updatedAt: new Date() },
            entryExists: false,
        });
        await expect(service.settle('charge-1', payment())).resolves.toEqual({ result: 'ALREADY' });
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(charges.claimSettlement).not.toHaveBeenCalled();
    });

    it('perder a disputa pelo claim vira ALREADY sem baixar', async () => {
        const { service, createEntry } = setup({ claimResult: false });
        await expect(service.settle('charge-1', payment())).resolves.toEqual({ result: 'ALREADY' });
        expect(createEntry.execute).not.toHaveBeenCalled();
    });

    it('título que não está aberto vira pendência e avisa o dono', async () => {
        const { service, createEntry, pending, notifier } = setup({ titleStatus: 'SETTLED' });
        const result = await service.settle('charge-1', payment());
        expect(result).toMatchObject({ result: 'PENDING' });
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'TITLE_NOT_OPEN', chargeId: 'charge-1' }),
        );
        expect(notifier.notify).toHaveBeenCalledTimes(1);
    });

    it('juros sem a conta de juros no histórico padrão não lança nada e aponta o papel', async () => {
        const { service, createEntry, pending, charges } = setup({
            accounts: { interestIncome: null },
        });
        await service.settle('charge-1', payment());
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(charges.claimSettlement).not.toHaveBeenCalled();
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'MISSING_ROLE', missingRole: 'interestIncome' }),
        );
    });

    it('pagamento sem encargos não exige a conta de juros', async () => {
        const { service } = setup({ accounts: { interestIncome: null } });
        const result = await service.settle(
            'charge-1',
            payment({ originalValue: 1000, value: 1000, interestValue: 0 }),
        );
        expect(result.result).toBe('SETTLED');
    });

    it('valor principal diferente do cobrado vira pendência, nunca baixa parcial silenciosa', async () => {
        const { service, createEntry, pending } = setup();
        await service.settle(
            'charge-1',
            payment({ originalValue: 900, value: 900, interestValue: 0 }),
        );
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'OTHER' }),
        );
    });

    it('total pago que não bate com principal mais juros vira pendência', async () => {
        const { service, createEntry, pending } = setup();
        await service.settle('charge-1', payment({ value: 1000 }));
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'OTHER' }),
        );
    });

    it('período fechado vira pendência e libera o claim para tentar de novo', async () => {
        const { service, createEntry, pending, current } = setup();
        createEntry.execute.mockRejectedValue(
            new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado'),
        );
        const result = await service.settle('charge-1', payment());
        expect(result).toMatchObject({ result: 'PENDING' });
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'PERIOD_CLOSED' }),
        );
        expect(current().settledEntryId).toBeNull();
    });

    it('erro inesperado sobe para nova tentativa e libera o claim', async () => {
        const { service, createEntry, current } = setup();
        createEntry.execute.mockRejectedValue(new Error('banco caiu'));
        await expect(service.settle('charge-1', payment())).rejects.toThrow('banco caiu');
        expect(current().settledEntryId).toBeNull();
    });

    it('pagamento sem data vira pendência com aviso, em vez de sumir', async () => {
        const { service, createEntry, pending, notifier } = setup();
        const result = await service.settle('charge-1', payment({ paymentDate: null }));
        expect(result).toMatchObject({ result: 'PENDING' });
        expect(createEntry.execute).not.toHaveBeenCalled();
        expect(pending.openOrUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'OTHER' }),
        );
        expect(notifier.notify).toHaveBeenCalledTimes(1);
    });

    it('pendência marca a cobrança como paga, para a tela e o link não mostrarem aberta', async () => {
        const { service, current } = setup({ titleStatus: 'SETTLED' });
        await service.settle('charge-1', payment());
        expect(current().status).toBe('RECEIVED');
        const card = setup({ titleStatus: 'SETTLED' });
        await card.service.settle(
            'charge-1',
            payment({ status: 'CONFIRMED', billingType: 'CREDIT_CARD' }),
        );
        expect(card.current().status).toBe('CONFIRMED');
    });

    it('fechar a pendência quando a baixa finalmente acontece', async () => {
        const { service, pending } = setup();
        await service.settle('charge-1', payment());
        expect(pending.resolveByCharge).toHaveBeenCalledWith('charge-1', null);
    });
});

describe('AutoSettlementService.settle: movimentação do extrato', () => {
    it('liga ao lançamento da baixa a movimentação RECEIVED do mesmo pagamento', async () => {
        const { service, movements } = setup({ movement: { id: 'm1', status: 'RECEIVED' } });
        const result = await service.settle('charge-1', payment());
        expect(movements.findByPayment).toHaveBeenCalledWith('integration-1', 'pay_1');
        expect(movements.resolve).toHaveBeenCalledWith('m1', 'RECEIVED', {
            status: 'CONCILIATED',
            titleId: 'title-1',
            entryId: (result as { entryId: string }).entryId,
        });
    });

    it('sem movimentação, ou com ela já resolvida, não liga nada nem cria outra', async () => {
        const none = setup();
        await none.service.settle('charge-1', payment());
        expect(none.movements.resolve).not.toHaveBeenCalled();
        expect(none.movements.record).not.toHaveBeenCalled();
        const done = setup({ movement: { id: 'm1', status: 'CONCILIATED' } });
        await done.service.settle('charge-1', payment());
        expect(done.movements.resolve).not.toHaveBeenCalled();
    });

    it('baixa que já existia (ALREADY) não liga de novo', async () => {
        const { service, movements } = setup({
            charge: { settledEntryId: 'e1' },
            entryExists: true,
            movement: { id: 'm1', status: 'RECEIVED' },
        });
        expect(await service.settle('charge-1', payment())).toEqual({ result: 'ALREADY' });
        expect(movements.resolve).not.toHaveBeenCalled();
    });

    it('falha ao ligar não desfaz a baixa', async () => {
        const { service, current } = setup({
            movement: { id: 'm1', status: 'RECEIVED' },
            linkFails: true,
        });
        expect(await service.settle('charge-1', payment())).toMatchObject({ result: 'SETTLED' });
        expect(current().status).toBe('RECEIVED');
    });
});
