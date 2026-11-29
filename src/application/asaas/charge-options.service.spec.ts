import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { ChargeOptionsService } from './charge-options.service.js';

const service = (row: Partial<AsaasIntegrationRecord> | null) =>
    new ChargeOptionsService({
        find: vi.fn(async () => (row ? { status: 'CONNECTED', ...row } : null)),
    } as unknown as AsaasIntegrationService);

describe('ChargeOptionsService', () => {
    it('sem integração a cobrança não está disponível', async () => {
        await expect(service(null).get('c1')).resolves.toEqual({
            enabled: false,
            methods: [],
            chargeByDefault: false,
        });
    });

    it('com integração devolve só meios e padrão, nunca dados da conta', async () => {
        const result = await service({
            methods: ['PIX', 'BOLETO'],
            chargeByDefault: true,
            apiKeyCiphertext: 'segredo',
            cashAccountId: 'cash',
        }).get('c1');
        expect(result).toEqual({
            enabled: true,
            methods: ['PIX', 'BOLETO'],
            chargeByDefault: true,
        });
    });
});
