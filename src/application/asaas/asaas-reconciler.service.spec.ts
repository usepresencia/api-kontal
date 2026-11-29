import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type {
    AsaasIntegrationRecord,
    IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import type {
    ITitleChargeRepository,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { AsaasReconcilerService } from './asaas-reconciler.service.js';

const now = new Date('2026-11-14T12:00:00.000Z');
const integration = (id: string, companyId: string) =>
    ({ id, companyId, status: 'CONNECTED' }) as AsaasIntegrationRecord;
const charge = (
    id: string,
    integrationId: string,
    status: TitleChargeRecord['status'] = 'PENDING',
) =>
    ({
        id,
        companyId: integrationId === 'i1' ? 'c1' : 'c2',
        integrationId,
        asaasPaymentId: `pay_${id}`,
        status,
    }) as TitleChargeRecord;
const remote = (overrides: Partial<AsaasPayment> = {}) =>
    ({ id: 'x', status: 'RECEIVED', billingType: 'PIX', ...overrides }) as AsaasPayment;

function setup(options: { inactive?: string[] } = {}) {
    const integrations = {
        listConnected: vi.fn(async () => [integration('i1', 'c1'), integration('i2', 'c2')]),
    } as unknown as IAsaasIntegrationRepository;
    const open: Record<string, TitleChargeRecord[]> = {
        i1: [charge('a', 'i1'), charge('b', 'i1')],
        i2: [charge('c', 'i2')],
    };
    const charges = {
        listOpen: vi.fn(async (integrationId: string) => open[integrationId]),
        update: vi.fn(),
    } as unknown as ITitleChargeRepository;
    const companies = {
        findById: vi.fn(async (id: string) => ({ isActive: !options.inactive?.includes(id) })),
    } as unknown as ICompanyRepository;
    const credentialService = {
        credentials: vi.fn(async () => ({ apiKey: 'k', environment: 'SANDBOX' })),
    } as unknown as AsaasIntegrationService;
    const gateway = new AsaasSimulatedGateway();
    const getPayment = vi.spyOn(gateway, 'getPayment');
    const settlement = {
        settle: vi.fn(async (_chargeId: string, ..._rest: unknown[]) => ({
            result: 'SETTLED',
            entryId: 'e',
        })),
    };
    return {
        service: new AsaasReconcilerService(
            integrations,
            charges,
            companies,
            credentialService,
            gateway,
            settlement as never,
        ),
        charges,
        getPayment,
        settlement,
    };
}

describe('AsaasReconcilerService.run', () => {
    it('baixa o que o Asaas já recebeu e o webhook perdeu, uma vez por cobrança', async () => {
        const { service, getPayment, settlement } = setup();
        getPayment.mockImplementation(async (_c, id) =>
            remote({ id, status: id === 'pay_b' ? 'PENDING' : 'RECEIVED' }),
        );
        await expect(service.run(now)).resolves.toEqual({ checked: 3, settled: 2 });
        expect(settlement.settle.mock.calls.map(call => call[0])).toEqual(['a', 'c']);
    });

    it('só confere cobranças criadas há mais de 15 minutos', async () => {
        const { service, charges, getPayment } = setup();
        getPayment.mockResolvedValue(remote({ status: 'PENDING' }));
        await service.run(now);
        expect(charges.listOpen).toHaveBeenCalledWith(
            'i1',
            new Date('2026-11-14T11:45:00.000Z'),
            expect.any(Number),
            undefined,
        );
    });

    it('atualiza o status quando o Asaas mostra vencida ou confirmada', async () => {
        const { service, charges, getPayment } = setup();
        getPayment.mockResolvedValue(remote({ status: 'OVERDUE' }));
        await service.run(now);
        expect(charges.update).toHaveBeenCalledWith('a', { status: 'OVERDUE' });
    });

    it('a falha de uma empresa não impede as outras', async () => {
        const { service, getPayment, settlement } = setup();
        getPayment.mockImplementation(async (_c, id) => {
            if (id === 'pay_a') throw new Error('Asaas fora do ar');
            return remote({ id });
        });
        const result = await service.run(now);
        expect(result.settled).toBe(2);
        expect(settlement.settle.mock.calls.map(call => call[0])).toEqual(['b', 'c']);
    });

    it('percorre todas as páginas, sem parar nas mais antigas', async () => {
        const { service, charges, getPayment } = setup();
        getPayment.mockResolvedValue(remote({ status: 'PENDING' }));
        const page = (prefix: string, size: number) =>
            Array.from({ length: size }, (_, index) => charge(`${prefix}${index}`, 'i1'));
        vi.mocked(charges.listOpen).mockImplementation(
            async (integrationId, _before, _limit, after) => {
                if (integrationId === 'i2') return [];
                return after === undefined ? page('a', 200) : after === 'a199' ? page('b', 5) : [];
            },
        );
        await expect(service.run(now)).resolves.toEqual({ checked: 205, settled: 0 });
        expect(charges.listOpen).toHaveBeenCalledWith(
            'i1',
            expect.any(Date),
            expect.any(Number),
            'a199',
        );
    });

    it('empresa inativa não é conferida', async () => {
        const { service, getPayment } = setup({ inactive: ['c2'] });
        getPayment.mockResolvedValue(remote({ status: 'PENDING' }));
        await expect(service.run(now)).resolves.toEqual({ checked: 2, settled: 0 });
    });
});
