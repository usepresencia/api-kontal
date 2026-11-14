import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() => {
    delete process.env.ASAAS_SIMULATED;
});

const { api, db } = useTestApp();

describe('simulação de pagamento fora do modo simulado', () => {
    it('a rota não existe: 404 mesmo para o proprietário', async () => {
        const seed = await seedLedger(db());
        await api()
            .post(
                '/api/v1/company/integrations/asaas/dev/titles/11111111-1111-4111-8111-111111111111/simulate-payment',
            )
            .set({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id })
            .send({})
            .expect(404);
    });
});
