import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import type {
    ITitleChargeRepository,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { PayLinkService } from './pay-link.service.js';

const credentials = { apiKey: 'chave', environment: 'SANDBOX' } as const;

const charge = (overrides: Partial<TitleChargeRecord> = {}): TitleChargeRecord => ({
    id: 'charge-1',
    companyId: 'company-1',
    titleId: 'title-1',
    integrationId: 'integration-1',
    asaasPaymentId: 'pay_1',
    asaasCustomerId: 'cus_1',
    publicToken: 'token-publico',
    methods: ['PIX', 'BOLETO'],
    billingType: null,
    status: 'PENDING',
    amount: 150,
    invoiceUrl: 'https://www.asaas.com/i/1',
    outdated: false,
    lastError: null,
    settledEntryId: null,
    paidMethod: null,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
});

function setup(row: TitleChargeRecord | null = charge(), companyActive = true) {
    const repository = {
        findByToken: vi.fn(async (token: string) =>
            row && token === row.publicToken ? row : null,
        ),
        update: vi.fn(async (_id: string, patch) => ({ ...row!, ...patch })),
    } as unknown as ITitleChargeRepository;
    const gateway = new AsaasSimulatedGateway();
    const update = vi
        .spyOn(gateway, 'updatePayment')
        .mockResolvedValue({ invoiceUrl: 'https://www.asaas.com/i/1-pix' } as never);
    const integrations = {
        credentials: vi.fn(async () => credentials),
    } as unknown as AsaasIntegrationService;
    const titles = {
        find: vi.fn(async () => ({
            title: {
                description: 'Mensalidade',
                expirationDate: new Date('2026-11-20T00:00:00.000Z'),
            },
            partyName: 'Ana',
            presetName: 'x',
        })),
    } as unknown as ITitleReadRepository;
    const companies = {
        findById: vi.fn(async () => ({ name: 'Empresa Teste', isActive: companyActive })),
    } as unknown as ICompanyRepository;
    return {
        service: new PayLinkService(repository, integrations, gateway, titles, companies),
        update,
        repository,
    };
}

describe('PayLinkService.resolve', () => {
    it('com mais de um meio pede a escolha, com os dados da cobrança', async () => {
        const { service } = setup();
        await expect(service.resolve('token-publico')).resolves.toEqual({
            state: 'CHOOSE',
            companyName: 'Empresa Teste',
            description: 'Mensalidade',
            amount: '150.00',
            dueDate: '2026-11-20',
            methods: ['PIX', 'BOLETO'],
        });
    });

    it('com um meio só, leva direto ao link do Asaas', async () => {
        const { service } = setup(charge({ methods: ['BOLETO'], billingType: 'BOLETO' }));
        await expect(service.resolve('token-publico')).resolves.toMatchObject({
            state: 'READY',
            url: 'https://www.asaas.com/i/1',
        });
    });

    it('depois de escolhido o meio, vai direto ao link', async () => {
        const { service } = setup(charge({ billingType: 'PIX' }));
        await expect(service.resolve('token-publico')).resolves.toMatchObject({
            state: 'READY',
        });
    });

    it.each([
        ['RECEIVED', 'PAID'],
        ['CONFIRMED', 'PAID'],
        ['CANCELLED', 'CANCELLED'],
    ] as const)('cobrança %s mostra %s sem link', async (status, state) => {
        const { service } = setup(charge({ status }));
        const result = await service.resolve('token-publico');
        expect(result.state).toBe(state);
        expect(result).not.toHaveProperty('url');
    });

    it('token desconhecido e empresa inativa dão o mesmo estado, sem dados', async () => {
        const unknown = await setup().service.resolve('outro-token');
        const inactive = await setup(charge(), false).service.resolve('token-publico');
        expect(unknown).toEqual({ state: 'UNAVAILABLE' });
        expect(inactive).toEqual({ state: 'UNAVAILABLE' });
    });

    it('nunca expõe chave, ids internos nem o id do Asaas', async () => {
        const { service } = setup();
        const text = JSON.stringify(await service.resolve('token-publico'));
        for (const secret of ['pay_1', 'cus_1', 'integration-1', 'company-1', 'chave'])
            expect(text).not.toContain(secret);
    });
});

describe('PayLinkService.choose', () => {
    it('ajusta o meio no Asaas, guarda a escolha e devolve o link', async () => {
        const { service, update, repository } = setup();
        await expect(service.choose('token-publico', 'PIX')).resolves.toEqual({
            url: 'https://www.asaas.com/i/1-pix',
        });
        expect(update).toHaveBeenCalledWith(credentials, 'pay_1', { billingType: 'PIX' });
        expect(repository.update).toHaveBeenCalledWith('charge-1', {
            billingType: 'PIX',
            invoiceUrl: 'https://www.asaas.com/i/1-pix',
        });
    });

    it('recusa meio que a cobrança não aceita sem falar com o Asaas', async () => {
        const { service, update } = setup();
        await expect(service.choose('token-publico', 'CREDIT_CARD')).rejects.toMatchObject({
            code: 'CHARGE_NOT_POSSIBLE',
        });
        expect(update).not.toHaveBeenCalled();
    });

    it('recusa escolha em cobrança paga, cancelada ou desconhecida', async () => {
        for (const row of [charge({ status: 'RECEIVED' }), charge({ status: 'CANCELLED' }), null]) {
            const { service, update } = setup(row);
            await expect(service.choose('token-publico', 'PIX')).rejects.toBeDefined();
            expect(update).not.toHaveBeenCalled();
        }
    });

    it('quando o Asaas não troca o meio, mantém o link com todos os meios', async () => {
        const { service, update } = setup();
        update.mockRejectedValue(new Error('Asaas: recusou'));
        await expect(service.choose('token-publico', 'PIX')).resolves.toEqual({
            url: 'https://www.asaas.com/i/1',
        });
    });
});
