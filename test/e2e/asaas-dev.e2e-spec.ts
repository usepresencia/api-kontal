import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { isoDay } from '@test/e2e/support/dates.js';
import { journalOf, seedLedger, titleBody } from '@test/e2e/support/ledger-fixtures.js';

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

beforeEach(async () => {
    seed = await seedLedger(db());
});

describe('simulação de pagamento em desenvolvimento', () => {
    it('paga a cobrança com juros e a baixa cai nas contas certas, como no webhook real', async () => {
        await api()
            .post('/api/v1/company/integrations/asaas')
            .set(await asAdmin())
            .send({
                apiKey: '$aact_hmlg_chave-de-teste-0001',
                environment: 'SANDBOX',
                methods: ['PIX', 'BOLETO'],
                chargeByDefault: true,
                cashAccountId: seed.accounts.bank,
            })
            .expect(200);
        const { body: title } = await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, { expirationDate: isoDay(-3) }))
            .expect(201);
        const result = await api()
            .post(`/api/v1/company/integrations/asaas/dev/titles/${title.id}/simulate-payment`)
            .set(await asAdmin())
            .send({ interestValue: 30, billingType: 'PIX' })
            .expect(200);
        expect(result.body).toEqual({ status: 'RECEIVED', settled: true });
        const entry = await db().entry.findFirstOrThrow({ where: { titleId: title.id } });
        expect(Number(entry.interestAmount)).toBe(30);
        const journal = await journalOf(db(), 'SETTLEMENT', entry.id);
        expect(journal.total).toBe('1030.00');
    });

    it('título sem cobrança dá 404', async () => {
        const { body: title } = await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed))
            .expect(201);
        await api()
            .post(`/api/v1/company/integrations/asaas/dev/titles/${title.id}/simulate-payment`)
            .set(await asAdmin())
            .send({})
            .expect(404);
    });
});
