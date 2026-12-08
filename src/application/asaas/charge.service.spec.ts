import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type {
    ITitleChargeRepository,
    NewTitleCharge,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { IClock } from '@/domain/clock.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { IPartyRepository } from '@/domain/repositories/party.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { AsaasPaymentIssuer } from './asaas-payment-issuer.service.js';
import { ChargePreparer } from './charge-preparer.service.js';
import { ChargeService } from './charge.service.js';

const COMPANY = 'company-1';
const TITLE = 'title-1';
const credentials = { apiKey: 'chave', environment: 'SANDBOX' } as const;
const today = new Date('2026-11-14T00:00:00.000Z');

const integration = (overrides: Partial<AsaasIntegrationRecord> = {}): AsaasIntegrationRecord => ({
    id: 'integration-1',
    companyId: COMPANY,
    environment: 'SANDBOX',
    apiKeyCiphertext: 'x',
    apiKeyLast4: '1234',
    webhookTokenHash: 'h',
    webhookId: 'wh',
    webhookStatus: 'OK',
    methods: ['PIX', 'BOLETO'],
    chargeByDefault: true,
    cashAccountId: 'cash',
    feeAccountId: null,
    status: 'CONNECTED',
    connectedAt: new Date('2026-11-01T00:00:00.000Z'),
    statementSyncedAt: null,
    ...overrides,
});

const titleView = (overrides: Record<string, unknown> = {}) => ({
    title: {
        id: TITLE,
        partyId: 'party-1',
        type: 'INCOME',
        status: 'OPEN',
        isOpening: false,
        description: 'Mensalidade de novembro',
        amount: 15000,
        remainingAmount: 15000,
        expirationDate: new Date('2026-11-20T00:00:00.000Z'),
        ...overrides,
    },
    presetName: 'Preset',
    partyName: 'Ana',
});

function setup(
    options: {
        title?: Record<string, unknown> | null;
        integration?: AsaasIntegrationRecord | null;
        /** Plano de contas do histórico padrão do título e da conta do Asaas. */
        plans?: { preset: string; cash: string };
    } = {},
) {
    const rows = new Map<string, TitleChargeRecord>();
    let sequence = 0;
    const repository: ITitleChargeRepository = {
        findById: vi.fn(),
        claimSettlement: vi.fn(),
        listOpen: vi.fn(),
        findByTitle: vi.fn(async (_c: string, titleId: string) => rows.get(titleId) ?? null),
        findByToken: vi.fn(),
        findByPayment: vi.fn(),
        customerIdForParty: vi.fn(async () => null),
        create: vi.fn(async (input: NewTitleCharge) => {
            const row: TitleChargeRecord = {
                ...input,
                id: `charge-${++sequence}`,
                outdated: false,
                lastError: null,
                settledEntryId: null,
                paidMethod: null,
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
            };
            rows.set(input.titleId, row);
            return row;
        }),
        update: vi.fn(async (id: string, patch) => {
            const current = [...rows.values()].find(row => row.id === id)!;
            const next = { ...current, ...patch };
            rows.set(current.titleId, next);
            return next;
        }),
    };
    const gateway = new AsaasSimulatedGateway();
    const integrationRow = options.integration === undefined ? integration() : options.integration;
    const integrations = {
        find: vi.fn(async () => integrationRow),
        credentials: vi.fn(async () => credentials),
    } as unknown as AsaasIntegrationService;
    const titles = {
        find: vi.fn(async () => (options.title === null ? null : titleView(options.title))),
    } as unknown as ITitleReadRepository;
    const parties = {
        findById: vi.fn(async () => ({
            party: {
                id: 'party-1',
                name: 'Ana',
                document: '12345678909',
                email: 'ana@example.test',
                phone: '11999999999',
            },
        })),
    } as unknown as IPartyRepository;
    const plans = options.plans ?? { preset: 'plan-1', cash: 'plan-1' };
    const presets = {
        findById: vi.fn(async () => ({ preset: { billingPlanId: plans.preset } })),
    } as unknown as IPresetRepository;
    const accounts = {
        findRefsByIds: vi.fn(async () => [{ id: 'cash', billingPlanId: plans.cash }]),
    } as unknown as IBillingAccountRepository;
    const clock = { today: () => today, now: () => today } as unknown as IClock;
    const config = {
        get: (key: string) => (key === 'KONTAL_WEB_URL' ? 'https://app.kontal.test' : undefined),
    } as unknown as ConfigService<Env, true>;
    const service = new ChargeService(
        repository,
        integrations,
        gateway,
        titles,
        config,
        new ChargePreparer(integrations, titles, presets, accounts),
        new AsaasPaymentIssuer(gateway, repository, parties, clock),
    );
    return { service, rows, gateway, repository };
}

describe('ChargeService.create', () => {
    it('cria o cliente e a cobrança com os dados do título e guarda o link público', async () => {
        const { service, rows, gateway } = setup();
        const createCustomer = vi.spyOn(gateway, 'createCustomer');
        const createPayment = vi.spyOn(gateway, 'createPayment');
        const view = await service.create(COMPANY, TITLE);
        expect(createCustomer).toHaveBeenCalledWith(credentials, {
            name: 'Ana',
            document: '12345678909',
            email: 'ana@example.test',
            phone: '11999999999',
            externalReference: 'party-1',
        });
        expect(createPayment).toHaveBeenCalledWith(
            credentials,
            expect.objectContaining({
                billingType: 'UNDEFINED',
                value: 150,
                dueDate: '2026-11-20',
                description: 'Mensalidade de novembro',
                externalReference: TITLE,
            }),
        );
        const row = rows.get(TITLE)!;
        expect(row.publicToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(row).toMatchObject({ status: 'PENDING', amount: 150, methods: ['PIX', 'BOLETO'] });
        expect(view.link).toBe(`https://app.kontal.test/pagar/${row.publicToken}`);
    });

    it('com um único meio permitido, a cobrança já nasce nele', async () => {
        const { service, gateway } = setup();
        const createPayment = vi.spyOn(gateway, 'createPayment');
        await service.create(COMPANY, TITLE, { methods: ['BOLETO'] });
        expect(createPayment).toHaveBeenCalledWith(
            credentials,
            expect.objectContaining({ billingType: 'BOLETO' }),
        );
    });

    it('reaproveita o cliente do Asaas já criado para a contraparte', async () => {
        const { service, gateway, repository } = setup();
        vi.mocked(repository.customerIdForParty).mockResolvedValue('cus_existente');
        const createCustomer = vi.spyOn(gateway, 'createCustomer');
        await service.create(COMPANY, TITLE);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    it('só reaproveita cliente do Asaas criado depois da última conexão', async () => {
        const { service, repository } = setup();
        await service.create(COMPANY, TITLE);
        expect(repository.customerIdForParty).toHaveBeenCalledWith(
            'integration-1',
            'party-1',
            new Date('2026-11-01T00:00:00.000Z'),
        );
    });

    it('recusa quando a conta do Asaas é de outro plano de contas que o histórico padrão', async () => {
        const { service, rows } = setup({ plans: { preset: 'plan-1', cash: 'plan-2' } });
        await expect(service.create(COMPANY, TITLE)).rejects.toMatchObject({
            code: 'CHARGE_NOT_POSSIBLE',
        });
        expect(rows.size).toBe(0);
    });

    it('é idempotente: uma cobrança ativa não é criada de novo', async () => {
        const { service, gateway } = setup();
        const first = await service.create(COMPANY, TITLE);
        const createPayment = vi.spyOn(gateway, 'createPayment');
        const second = await service.create(COMPANY, TITLE);
        expect(second.id).toBe(first.id);
        expect(createPayment).not.toHaveBeenCalled();
    });

    it('título vencido é cobrado com vencimento de hoje', async () => {
        const { service, gateway } = setup({
            title: { expirationDate: new Date('2026-10-01T00:00:00.000Z') },
        });
        const createPayment = vi.spyOn(gateway, 'createPayment');
        await service.create(COMPANY, TITLE);
        expect(createPayment).toHaveBeenCalledWith(
            credentials,
            expect.objectContaining({ dueDate: '2026-11-14' }),
        );
    });

    it.each([
        ['conta a pagar', { type: 'EXPENSE' }],
        ['título de implantação', { isOpening: true }],
        ['título já baixado', { status: 'SETTLED' }],
    ])('recusa %s', async (_name, title) => {
        const { service, rows } = setup({ title });
        await expect(service.create(COMPANY, TITLE)).rejects.toMatchObject({
            code: 'CHARGE_NOT_POSSIBLE',
        });
        expect(rows.size).toBe(0);
    });

    it('recusa meio que a integração não aceita e empresa sem integração', async () => {
        await expect(
            setup().service.create(COMPANY, TITLE, { methods: ['CREDIT_CARD'] }),
        ).rejects.toMatchObject({ code: 'CHARGE_NOT_POSSIBLE' });
        await expect(
            setup({ integration: null }).service.create(COMPANY, TITLE),
        ).rejects.toMatchObject({ code: 'ASAAS_NOT_CONNECTED' });
    });

    it('falha do Asaas vira erro de domínio e nada é gravado', async () => {
        const { service, gateway, rows } = setup();
        vi.spyOn(gateway, 'createPayment').mockRejectedValue(new Error('Asaas: fora do ar'));
        await expect(service.create(COMPANY, TITLE)).rejects.toMatchObject({
            code: 'ASAAS_REQUEST_FAILED',
        });
        expect(rows.size).toBe(0);
    });
});

describe('ChargeService.cancel, reissue e syncTitle', () => {
    it('cancela no Asaas e marca a cobrança como cancelada', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        const cancel = vi.spyOn(gateway, 'cancelPayment');
        await service.cancel(COMPANY, TITLE);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(rows.get(TITLE)!.status).toBe('CANCELLED');
    });

    it('cobrança já paga não é cancelada', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        rows.set(TITLE, { ...rows.get(TITLE)!, status: 'RECEIVED' });
        const cancel = vi.spyOn(gateway, 'cancelPayment');
        await service.cancel(COMPANY, TITLE);
        expect(cancel).not.toHaveBeenCalled();
    });

    it('falha ao cancelar guarda o motivo e avisa quem chamou', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        vi.spyOn(gateway, 'cancelPayment').mockRejectedValue(new Error('Asaas: indisponível'));
        await expect(service.cancel(COMPANY, TITLE)).rejects.toMatchObject({
            code: 'ASAAS_REQUEST_FAILED',
        });
        expect(rows.get(TITLE)!.lastError).toMatch(/Asaas/);
        expect(rows.get(TITLE)!.status).toBe('PENDING');
    });

    it('não reemite cobrança cancelada: ela continua cancelada', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        rows.set(TITLE, { ...rows.get(TITLE)!, status: 'CANCELLED' });
        const createPayment = vi.spyOn(gateway, 'createPayment');
        const cancel = vi.spyOn(gateway, 'cancelPayment');
        const view = await service.reissue(COMPANY, TITLE);
        expect(view.status).toBe('CANCELLED');
        expect(createPayment).not.toHaveBeenCalled();
        expect(cancel).not.toHaveBeenCalled();
    });

    it('se a cobrança antiga não pôde ser cancelada, não emite outra por cima', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        const before = rows.get(TITLE)!.asaasPaymentId;
        vi.spyOn(gateway, 'cancelPayment').mockRejectedValue(new Error('Asaas: indisponível'));
        const createPayment = vi.spyOn(gateway, 'createPayment');
        await expect(service.reissue(COMPANY, TITLE)).rejects.toMatchObject({
            code: 'ASAAS_REQUEST_FAILED',
        });
        expect(createPayment).not.toHaveBeenCalled();
        expect(rows.get(TITLE)!.asaasPaymentId).toBe(before);
        expect(rows.get(TITLE)!.lastError).toMatch(/Asaas/);
    });

    it('cobrança antiga que o Asaas já não conhece (404) não impede a nova', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        const before = rows.get(TITLE)!.asaasPaymentId;
        vi.spyOn(gateway, 'cancelPayment').mockRejectedValue(
            Object.assign(new Error('Asaas: não encontrada'), { status: 404 }),
        );
        await service.reissue(COMPANY, TITLE);
        expect(rows.get(TITLE)!.asaasPaymentId).not.toBe(before);
    });

    it('reemitir cobra o saldo restante e mantém o mesmo link', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        const before = rows.get(TITLE)!;
        const createPayment = vi.spyOn(gateway, 'createPayment');
        const reissued = await service.reissue(COMPANY, TITLE);
        expect(createPayment).toHaveBeenCalledWith(
            credentials,
            expect.objectContaining({ value: 150 }),
        );
        expect(rows.get(TITLE)!.publicToken).toBe(before.publicToken);
        expect(rows.get(TITLE)!.asaasPaymentId).not.toBe(before.asaasPaymentId);
        expect(reissued.link).toContain(before.publicToken);
    });

    it('syncTitle atualiza o vencimento e, se o Asaas recusar, marca desatualizada sem lançar', async () => {
        const { service, rows, gateway } = setup({
            title: { expirationDate: new Date('2026-12-05T00:00:00.000Z') },
        });
        await service.create(COMPANY, TITLE);
        const update = vi.spyOn(gateway, 'updatePayment');
        await service.syncTitle(COMPANY, TITLE);
        expect(update).toHaveBeenCalledWith(
            credentials,
            rows.get(TITLE)!.asaasPaymentId,
            expect.objectContaining({ dueDate: '2026-12-05' }),
        );
        expect(rows.get(TITLE)!.outdated).toBe(false);
        update.mockRejectedValue(new Error('Asaas: recusou'));
        await expect(service.syncTitle(COMPANY, TITLE)).resolves.toBeUndefined();
        expect(rows.get(TITLE)!.outdated).toBe(true);
    });
});

describe('ChargeService.snapshot e cancelDetached', () => {
    it('captura o pagamento ativo e cancela depois que a linha some', async () => {
        const { service, rows, gateway } = setup();
        await service.create(COMPANY, TITLE);
        const paymentId = rows.get(TITLE)!.asaasPaymentId;
        await expect(service.snapshot(COMPANY, TITLE)).resolves.toEqual({
            asaasPaymentId: paymentId,
        });
        const cancel = vi.spyOn(gateway, 'cancelPayment');
        await service.cancelDetached(COMPANY, paymentId);
        expect(cancel).toHaveBeenCalledWith(credentials, paymentId);
    });

    it('sem cobrança ativa não há o que capturar', async () => {
        const { service, rows } = setup();
        await expect(service.snapshot(COMPANY, TITLE)).resolves.toBeNull();
        await service.create(COMPANY, TITLE);
        rows.set(TITLE, { ...rows.get(TITLE)!, status: 'RECEIVED' });
        await expect(service.snapshot(COMPANY, TITLE)).resolves.toBeNull();
    });
});

describe('ChargeService.get', () => {
    it('devolve null sem cobrança e a visão com link quando existe', async () => {
        const { service } = setup();
        await expect(service.get(COMPANY, TITLE)).resolves.toBeNull();
        await service.create(COMPANY, TITLE);
        await expect(service.get(COMPANY, TITLE)).resolves.toMatchObject({
            titleId: TITLE,
            amount: '150.00',
            status: 'PENDING',
        });
    });
});
