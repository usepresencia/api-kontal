import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type {
    IPendingSettlementRepository,
    PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import type { ITitleChargeRepository } from '@/domain/asaas/title-charge.repository.interface.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import type { AutoSettlementService } from './auto-settlement.service.js';
import type { CreateBillingAccountService } from '@/application/billing/create-billing-account.service.js';
import type { UpdatePresetService } from '@/application/ledger/presets/update-preset.service.js';
import { PendingRoleResolver } from './pending-role-resolver.service.js';
import { PendingSettlementRetrier } from './pending-settlement-retrier.service.js';
import { PendingSettlementsService } from './pending-settlements.service.js';

const COMPANY = 'company-1';
const credentials = { apiKey: 'k', environment: 'SANDBOX' } as const;

const pendingRecord = (
    overrides: Partial<PendingSettlementRecord> = {},
): PendingSettlementRecord => ({
    id: 'pending-1',
    companyId: COMPANY,
    chargeId: 'charge-1',
    titleId: 'title-1',
    reason: 'MISSING_ROLE',
    missingRole: 'interestIncome',
    status: 'OPEN',
    payload: {
        principal: 100000,
        interest: 1000,
        fine: 0,
        discount: 0,
        paidAt: '2026-11-14T00:00:00.000Z',
        method: 'PIX',
        message: 'Falta a conta de juros',
    },
    lastNotifiedAt: null,
    createdAt: new Date('2026-11-14T10:00:00Z'),
    ...overrides,
});

const planAccount = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    account: {
        id,
        name,
        code: `3.1.${id}`,
        accountType: 'ANALYTIC',
        nature: 'REVENUE',
        isActive: true,
        parentId: 'root',
        billingPlanId: 'plan-1',
        level: 2,
        ...extra,
    },
    parentName: null,
    billingPlanName: 'Plano',
});

const presetView = (id: string, name: string, accounts: Record<string, string | null>) => ({
    preset: {
        id,
        name,
        description: '',
        isActive: true,
        billingPlanId: 'plan-1',
        accounts: { interestIncome: null, discountGranted: null, ...accounts },
    },
    billingPlanName: 'Plano',
    accountNames: {},
});

function setup(
    options: {
        pending?: PendingSettlementRecord | null;
        accounts?: ReturnType<typeof planAccount>[];
        presets?: ReturnType<typeof presetView>[];
        settleResult?: 'SETTLED' | 'PENDING';
    } = {},
) {
    const pending = options.pending === undefined ? pendingRecord() : options.pending;
    const pendings = {
        findById: vi.fn(async (companyId: string) => (companyId === COMPANY ? pending : null)),
        listOpen: vi.fn(async () => (pending ? [pending] : [])),
        listDueForReminder: vi.fn(),
        resolveById: vi.fn(async () => undefined),
    } as unknown as IPendingSettlementRepository;
    const titles = {
        find: vi.fn(async () => ({
            title: { id: 'title-1', description: 'Mensalidade', presetId: 'preset-1' },
        })),
    } as unknown as ITitleReadRepository;
    const presetList = options.presets ?? [
        presetView('preset-1', 'Vendas', {}),
        presetView('preset-2', 'Serviços', {}),
    ];
    const presets = {
        findById: vi.fn(
            async (_c: string, id: string) => presetList.find(p => p.preset.id === id) ?? null,
        ),
        list: vi.fn(async () => ({
            items: presetList,
            total: presetList.length,
            page: 1,
            pageSize: 100,
        })),
    } as unknown as IPresetRepository;
    const accounts = {
        listByPlan: vi.fn(
            async () =>
                options.accounts ?? [
                    planAccount('juros', 'Juros recebidos'),
                    planAccount('outra', 'Receita diversa'),
                ],
        ),
    } as unknown as IBillingAccountRepository;
    const createAccount = {
        execute: vi.fn(async () => planAccount('nova', 'Juros recebidos')),
    } as unknown as CreateBillingAccountService;
    const updatePreset = {
        execute: vi.fn(async (_companyId: string, _presetId: string, ..._rest: unknown[]) => ({})),
    };
    const charges = {
        findById: vi.fn(async () => ({
            id: 'charge-1',
            companyId: COMPANY,
            asaasPaymentId: 'pay_1',
            integrationId: 'integration-1',
        })),
    } as unknown as ITitleChargeRepository;
    const gateway = new AsaasSimulatedGateway();
    vi.spyOn(gateway, 'getPayment').mockResolvedValue({
        id: 'pay_1',
        status: 'RECEIVED',
        billingType: 'PIX',
    } as AsaasPayment);
    const integrations = {
        credentials: vi.fn(async () => credentials),
    } as unknown as AsaasIntegrationService;
    const settlement = {
        settle: vi.fn(async (..._args: unknown[]) => ({
            result: options.settleResult ?? 'SETTLED',
            entryId: 'entry-1',
            pendingId: 'pending-1',
        })),
    };
    const service = new PendingSettlementsService(
        pendings,
        titles,
        presets,
        new PendingRoleResolver(
            pendings,
            titles,
            presets,
            accounts,
            createAccount,
            updatePreset as unknown as UpdatePresetService,
        ),
        new PendingSettlementRetrier(
            charges,
            gateway,
            integrations,
            settlement as unknown as AutoSettlementService,
        ),
    );
    return { service, updatePreset, createAccount, settlement, pendings };
}

describe('PendingSettlementsService.list', () => {
    it('lista as pendências abertas com o título e o histórico padrão', async () => {
        const { service } = setup();
        await expect(service.list(COMPANY)).resolves.toEqual([
            {
                id: 'pending-1',
                titleId: 'title-1',
                titleDescription: 'Mensalidade',
                presetId: 'preset-1',
                presetName: 'Vendas',
                reason: 'MISSING_ROLE',
                missingRole: 'interestIncome',
                message: 'Falta a conta de juros',
                amount: '1010.00',
                createdAt: '2026-11-14T10:00:00.000Z',
            },
        ]);
    });
});

describe('PendingSettlementsService.options', () => {
    it('sugere as contas do plano para o papel faltante', async () => {
        const { service } = setup();
        const options = await service.options(COMPANY, 'pending-1');
        expect(options).toMatchObject({
            role: 'interestIncome',
            presetId: 'preset-1',
            copiedFrom: null,
            canCreateDefault: false,
        });
        expect(options.candidates.map(item => item.accountId)).toEqual(['juros', 'outra']);
    });

    it('com contas de receita sem nome de juros, ainda oferece criar a conta padrão', async () => {
        const { service } = setup({ accounts: [planAccount('venda', 'Receita de vendas')] });
        expect(await service.options(COMPANY, 'pending-1')).toMatchObject({
            canCreateDefault: true,
        });
    });

    it('sem nenhuma conta compatível oferece criar a conta padrão', async () => {
        const { service } = setup({
            accounts: [planAccount('x', 'Despesa', { nature: 'EXPENSE' })],
        });
        expect(await service.options(COMPANY, 'pending-1')).toMatchObject({
            candidates: [],
            canCreateDefault: true,
        });
    });

    it('copia o vínculo de outro histórico padrão do plano', async () => {
        const { service } = setup({
            presets: [
                presetView('preset-1', 'Vendas', {}),
                presetView('preset-2', 'Serviços', { interestIncome: 'juros' }),
            ],
        });
        expect((await service.options(COMPANY, 'pending-1')).copiedFrom).toEqual({
            presetId: 'preset-2',
            presetName: 'Serviços',
            accountId: 'juros',
        });
    });

    it('pendência de outra empresa não existe', async () => {
        const { service } = setup();
        await expect(service.options('outra-empresa', 'pending-1')).rejects.toMatchObject({
            code: 'CHARGE_NOT_FOUND',
        });
    });
});

describe('PendingSettlementsService.resolve', () => {
    it('vincula a conta ao histórico padrão e reprocessa a baixa', async () => {
        const { service, updatePreset, settlement } = setup();
        await expect(
            service.resolve(
                COMPANY,
                'owner-1',
                'pending-1',
                { type: 'LINK', accountId: 'juros' },
                'PRESET',
            ),
        ).resolves.toEqual({ settled: 1, stillPending: 0 });
        expect(updatePreset.execute).toHaveBeenCalledTimes(1);
        expect(updatePreset.execute).toHaveBeenCalledWith(
            COMPANY,
            'preset-1',
            expect.objectContaining({
                accounts: expect.objectContaining({ interestIncome: 'juros' }),
            }),
        );
        expect(settlement.settle).toHaveBeenCalledWith('charge-1', expect.anything(), 'owner-1');
    });

    it('recusa conta que não serve ao papel, sem alterar nada', async () => {
        const { service, updatePreset } = setup();
        await expect(
            service.resolve(
                COMPANY,
                'owner-1',
                'pending-1',
                { type: 'LINK', accountId: 'inexistente' },
                'PRESET',
            ),
        ).rejects.toMatchObject({ code: 'ASAAS_ACCOUNT_INVALID' });
        expect(updatePreset.execute).not.toHaveBeenCalled();
    });

    it('com escopo do plano, aplica também aos outros históricos que não têm o papel', async () => {
        const { service, updatePreset } = setup({
            presets: [
                presetView('preset-1', 'Vendas', {}),
                presetView('preset-2', 'Serviços', {}),
                presetView('preset-3', 'Já tem', { interestIncome: 'outra' }),
            ],
        });
        await service.resolve(
            COMPANY,
            'owner-1',
            'pending-1',
            { type: 'LINK', accountId: 'juros' },
            'PLAN',
        );
        expect(updatePreset.execute.mock.calls.map(call => call[1]).sort()).toEqual([
            'preset-1',
            'preset-2',
        ]);
    });

    it('cria a conta padrão só quando não há candidata, e a vincula', async () => {
        const { service, createAccount, updatePreset } = setup({
            accounts: [
                planAccount('raiz', 'Receitas', {
                    accountType: 'SYNTHETIC',
                    parentId: null,
                    level: 1,
                }),
            ],
        });
        await service.resolve(
            COMPANY,
            'owner-1',
            'pending-1',
            { type: 'CREATE_DEFAULT' },
            'PRESET',
        );
        expect(createAccount.execute).toHaveBeenCalledWith(
            COMPANY,
            expect.objectContaining({
                name: 'Juros recebidos',
                accountType: 'ANALYTIC',
                nature: 'REVENUE',
                parentId: 'raiz',
                billingPlanId: 'plan-1',
            }),
        );
        expect(updatePreset.execute).toHaveBeenCalledWith(
            COMPANY,
            'preset-1',
            expect.objectContaining({
                accounts: expect.objectContaining({ interestIncome: 'nova' }),
            }),
        );
    });

    it('não cria conta padrão se já existe candidata', async () => {
        const { service, createAccount } = setup();
        await expect(
            service.resolve(COMPANY, 'owner-1', 'pending-1', { type: 'CREATE_DEFAULT' }, 'PRESET'),
        ).rejects.toMatchObject({ code: 'ASAAS_ACCOUNT_INVALID' });
        expect(createAccount.execute).not.toHaveBeenCalled();
    });

    it('pendência que não é de conta faltante não tem correção por aqui', async () => {
        const { service } = setup({
            pending: pendingRecord({ reason: 'PERIOD_CLOSED', missingRole: null }),
        });
        await expect(
            service.resolve(COMPANY, 'owner-1', 'pending-1', { type: 'CREATE_DEFAULT' }, 'PRESET'),
        ).rejects.toMatchObject({ code: 'CHARGE_NOT_POSSIBLE' });
    });

    it('conta quantas baixas ainda ficaram pendentes depois do reprocessamento', async () => {
        const { service } = setup({ settleResult: 'PENDING' });
        await expect(
            service.resolve(
                COMPANY,
                'owner-1',
                'pending-1',
                { type: 'LINK', accountId: 'juros' },
                'PRESET',
            ),
        ).resolves.toEqual({ settled: 0, stillPending: 1 });
    });
});

describe('PendingSettlementsService.dismiss', () => {
    it('o dono dispensa uma pendência que não tem correção, e fica registrado quem foi', async () => {
        const { service, pendings } = setup({
            pending: pendingRecord({ reason: 'TITLE_NOT_OPEN', missingRole: null }),
        });
        await service.dismiss(COMPANY, 'owner-1', 'pending-1');
        expect(pendings.resolveById).toHaveBeenCalledWith('pending-1', 'owner-1');
    });

    it('pendência de outra empresa ou já fechada não existe', async () => {
        const { service } = setup();
        await expect(
            service.dismiss('outra-empresa', 'owner-1', 'pending-1'),
        ).rejects.toMatchObject({
            code: 'CHARGE_NOT_FOUND',
        });
        const closed = setup({ pending: pendingRecord({ status: 'RESOLVED' }) });
        await expect(closed.service.dismiss(COMPANY, 'owner-1', 'pending-1')).rejects.toMatchObject(
            {
                code: 'CHARGE_NOT_FOUND',
            },
        );
    });
});

describe('PendingSettlementsService.retry', () => {
    it('tenta a baixa de novo com os dados atuais do Asaas', async () => {
        const { service, settlement } = setup({
            pending: pendingRecord({ reason: 'PERIOD_CLOSED', missingRole: null }),
        });
        await expect(service.retry(COMPANY, 'owner-1', 'pending-1')).resolves.toEqual({
            settled: 1,
            stillPending: 0,
        });
        expect(settlement.settle).toHaveBeenCalledWith('charge-1', expect.anything(), 'owner-1');
    });

    it('continua pendente se a baixa ainda não é possível', async () => {
        const { service } = setup({
            pending: pendingRecord({ reason: 'PERIOD_CLOSED', missingRole: null }),
            settleResult: 'PENDING',
        });
        await expect(service.retry(COMPANY, 'owner-1', 'pending-1')).resolves.toEqual({
            settled: 0,
            stillPending: 1,
        });
    });
});
