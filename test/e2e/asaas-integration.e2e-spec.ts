import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() =>
    Object.assign(process.env, {
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'a'.repeat(64),
        ASAAS_SIMULATED: 'true',
    }),
);

const { api, db } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const KEY = '$aact_hmlg_chave-muito-secreta-1234';
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });
const body = () => ({
    apiKey: KEY,
    environment: 'SANDBOX',
    methods: ['PIX', 'BOLETO'],
    chargeByDefault: true,
    cashAccountId: seed.accounts.bank,
});

beforeEach(async () => {
    seed = await seedLedger(db());
});

describe('integração com o Asaas', () => {
    it('só o proprietário conecta', async () => {
        const operational = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
        });
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(operational)
            .set('X-Tenant-Id', seed.company.id)
            .send(body())
            .expect(403);
    });

    it('conecta, cifra a chave e nunca a devolve', async () => {
        const headers = await asAdmin();
        const connected = await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send(body())
            .expect(200);
        expect(connected.body).toMatchObject({
            status: 'CONNECTED',
            webhookStatus: 'OK',
            apiKeyLast4: '1234',
            simulated: true,
        });
        expect(JSON.stringify(connected.body)).not.toContain('chave-muito-secreta');
        const read = await api().get('/api/v1/company/integrations/asaas').set(headers).expect(200);
        expect(read.body.integration).toMatchObject({ apiKeyLast4: '1234' });
        expect(JSON.stringify(read.body)).not.toContain('chave-muito-secreta');
        const row = await db().asaasIntegration.findUniqueOrThrow({
            where: { companyId: seed.company.id },
        });
        expect(row.apiKeyCiphertext).not.toContain('chave-muito-secreta');
        expect(row.webhookTokenHash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('recusa conta de caixa que não é de ativo e dados inválidos', async () => {
        const headers = await asAdmin();
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send({ ...body(), cashAccountId: seed.accounts.revenue })
            .expect(400);
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send({ ...body(), methods: [] })
            .expect(400);
        expect(await db().asaasIntegration.count()).toBe(0);
    });

    it('configura a conta de tarifas, recusa conta inválida e a remove com null', async () => {
        const headers = await asAdmin();
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send(body())
            .expect(200);
        const patch = (feeAccountId: string | null) =>
            api().patch('/api/v1/company/integrations/asaas').set(headers).send({ feeAccountId });
        const saved = await patch(seed.accounts.expense).expect(200);
        expect(saved.body.feeAccountId).toBe(seed.accounts.expense);
        const read = await api().get('/api/v1/company/integrations/asaas').set(headers).expect(200);
        expect(read.body.integration.feeAccountId).toBe(seed.accounts.expense);
        await patch(seed.accounts.bank).expect(400);
        await patch(seed.accounts.revenue).expect(400);
        expect(
            (
                await db().asaasIntegration.findUniqueOrThrow({
                    where: { companyId: seed.company.id },
                })
            ).feeAccountId,
        ).toBe(seed.accounts.expense);
        const cleared = await patch(null).expect(200);
        expect(cleared.body.feeAccountId).toBeNull();
    });

    it('a conta de tarifas em uso não pode ser apagada do banco', async () => {
        const headers = await asAdmin();
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send(body())
            .expect(200);
        await api()
            .patch('/api/v1/company/integrations/asaas')
            .set(headers)
            .send({ feeAccountId: seed.accounts.expense })
            .expect(200);
        await expect(
            db().billingAccount.delete({ where: { id: seed.accounts.expense } }),
        ).rejects.toThrow();
    });

    it('atualiza, testa e desconecta', async () => {
        const headers = await asAdmin();
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(headers)
            .send(body())
            .expect(200);
        const updated = await api()
            .patch('/api/v1/company/integrations/asaas')
            .set(headers)
            .send({ methods: ['CREDIT_CARD'], chargeByDefault: false })
            .expect(200);
        expect(updated.body).toMatchObject({ methods: ['CREDIT_CARD'], chargeByDefault: false });
        await api().post('/api/v1/company/integrations/asaas/test').set(headers).expect(200);
        await api().delete('/api/v1/company/integrations/asaas').set(headers).expect(204);
        expect((await api().get('/api/v1/company/integrations/asaas').set(headers)).body).toEqual({
            integration: null,
        });
    });
});
