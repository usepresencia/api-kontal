import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger, titleBody } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() =>
    Object.assign(process.env, {
        KONTAL_WEB_URL: 'https://app.kontal.test',
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'a'.repeat(64),
        ASAAS_SIMULATED: 'true',
    }),
);

const { api, db } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

async function chargedTitle(methods: string[] = ['PIX', 'BOLETO']) {
    await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            apiKey: '$aact_hmlg_chave-de-teste-0001',
            environment: 'SANDBOX',
            methods,
            chargeByDefault: true,
            cashAccountId: seed.accounts.bank,
        })
        .expect(200);
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed))
        .expect(201);
    return db().titleCharge.findUniqueOrThrow({ where: { titleId: body.id } });
}

beforeEach(async () => {
    seed = await seedLedger(db());
});

describe('link público de pagamento', () => {
    it('abre sem login, pede o meio e depois leva ao pagamento', async () => {
        const charge = await chargedTitle();
        const page = await api().get(`/api/v1/public/pay/${charge.publicToken}`).expect(200);
        expect(page.body).toMatchObject({
            state: 'CHOOSE',
            companyName: 'Empresa',
            amount: '1000.00',
            methods: ['PIX', 'BOLETO'],
        });
        const text = JSON.stringify(page.body);
        for (const secret of [charge.asaasPaymentId, charge.integrationId, seed.company.id])
            expect(text).not.toContain(secret);
        const chosen = await api()
            .post(`/api/v1/public/pay/${charge.publicToken}/method`)
            .send({ method: 'PIX' })
            .expect(200);
        expect(chosen.body.url).toMatch(/^http/);
        expect(
            (await db().titleCharge.findUniqueOrThrow({ where: { id: charge.id } })).billingType,
        ).toBe('PIX');
        const after = await api().get(`/api/v1/public/pay/${charge.publicToken}`).expect(200);
        expect(after.body.state).toBe('READY');
    });

    it('com um meio só, vai direto ao link', async () => {
        const charge = await chargedTitle(['BOLETO']);
        const page = await api().get(`/api/v1/public/pay/${charge.publicToken}`).expect(200);
        expect(page.body).toMatchObject({ state: 'READY', url: charge.invoiceUrl });
    });

    it('token desconhecido e meio não permitido não dão pistas', async () => {
        const charge = await chargedTitle();
        const unknown = await api().get('/api/v1/public/pay/token-que-nao-existe').expect(200);
        expect(unknown.body).toEqual({ state: 'UNAVAILABLE' });
        await api()
            .post(`/api/v1/public/pay/${charge.publicToken}/method`)
            .send({ method: 'CREDIT_CARD' })
            .expect(400);
        await api()
            .post(`/api/v1/public/pay/${charge.publicToken}/method`)
            .send({ method: 'DINHEIRO' })
            .expect(400);
    });

    it('cobrança cancelada mostra mensagem, sem link', async () => {
        const charge = await chargedTitle();
        await db().titleCharge.update({ where: { id: charge.id }, data: { status: 'CANCELLED' } });
        const page = await api().get(`/api/v1/public/pay/${charge.publicToken}`).expect(200);
        expect(page.body).toEqual({ state: 'CANCELLED' });
    });
});
