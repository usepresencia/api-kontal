import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() =>
    Object.assign(process.env, {
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'a'.repeat(64),
        ASAAS_SIMULATED: 'true',
    }),
);

const { api, db, resolve } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });
const event = (id = 'evt_1') => ({ id, event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } });

async function connect() {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const { body } = await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            apiKey: '$aact_hmlg_chave-de-teste-0001',
            environment: 'SANDBOX',
            methods: ['PIX'],
            chargeByDefault: false,
            cashAccountId: seed.accounts.bank,
        })
        .expect(200);
    return { id: body.id as string, token: register.mock.calls.at(-1)![1].token };
}

beforeEach(async () => {
    seed = await seedLedger(db());
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('webhook do Asaas', () => {
    it('aceita o evento com o token da empresa e ignora o repetido', async () => {
        const { id, token } = await connect();
        const url = `/api/v1/public/integrations/asaas/webhook/${id}`;
        await api().post(url).set('asaas-access-token', token).send(event()).expect(200);
        await api().post(url).set('asaas-access-token', token).send(event()).expect(200);
        await api().post(url).set('asaas-access-token', token).send(event('evt_2')).expect(200);
        const rows = await db().asaasWebhookEvent.findMany({ orderBy: { eventId: 'asc' } });
        expect(rows.map(row => row.eventId)).toEqual(['evt_1', 'evt_2']);
        expect(rows[0]).toMatchObject({
            integrationId: id,
            type: 'PAYMENT_RECEIVED',
            asaasPaymentId: 'pay_1',
            processedAt: null,
        });
    });

    it('token errado, ausente ou integração desconhecida dão 401 e nada é gravado', async () => {
        const { id } = await connect();
        const url = `/api/v1/public/integrations/asaas/webhook/${id}`;
        await api().post(url).set('asaas-access-token', 'errado').send(event()).expect(401);
        await api().post(url).send(event()).expect(401);
        await api()
            .post('/api/v1/public/integrations/asaas/webhook/11111111-1111-4111-8111-111111111111')
            .set('asaas-access-token', 'qualquer')
            .send(event())
            .expect(401);
        expect(await db().asaasWebhookEvent.count()).toBe(0);
    });

    it('depois de desconectar, o token antigo deixa de valer', async () => {
        const { id, token } = await connect();
        await api()
            .delete('/api/v1/company/integrations/asaas')
            .set(await asAdmin())
            .expect(204);
        await api()
            .post(`/api/v1/public/integrations/asaas/webhook/${id}`)
            .set('asaas-access-token', token)
            .send(event())
            .expect(401);
    });

    it('empresa inativa responde 200 sem gravar', async () => {
        const { id, token } = await connect();
        await db().company.update({ where: { id: seed.company.id }, data: { isActive: false } });
        await api()
            .post(`/api/v1/public/integrations/asaas/webhook/${id}`)
            .set('asaas-access-token', token)
            .send(event())
            .expect(200);
        expect(await db().asaasWebhookEvent.count()).toBe(0);
    });
});
