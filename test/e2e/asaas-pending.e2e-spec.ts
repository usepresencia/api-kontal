import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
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

const { api, db, resolve } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
let integration: { id: string; token: string };
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

/** Cobrança paga com juros num histórico padrão sem a conta de juros: fica pendente. */
async function pendingPayment() {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const connected = await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            apiKey: '$aact_hmlg_chave-de-teste-0001',
            environment: 'SANDBOX',
            methods: ['PIX'],
            chargeByDefault: true,
            cashAccountId: seed.accounts.bank,
        })
        .expect(200);
    integration = { id: connected.body.id, token: register.mock.calls.at(-1)![1].token };
    await db().presetAccount.deleteMany({
        where: { presetId: seed.preset.id, role: 'interestIncome' },
    });
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed, { expirationDate: isoDay(-2) }))
        .expect(201);
    const charge = await db().titleCharge.findUniqueOrThrow({ where: { titleId: body.id } });
    resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, { interestValue: 25 });
    await api()
        .post(`/api/v1/public/integrations/asaas/webhook/${integration.id}`)
        .set('asaas-access-token', integration.token)
        .send({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: charge.asaasPaymentId } })
        .expect(200);
    const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId: 'evt_1' } });
    await resolve(AsaasEventProcessor).process(row.id);
    const pending = await db().pendingSettlement.findFirstOrThrow({ where: { titleId: body.id } });
    return { titleId: body.id as string, pendingId: pending.id };
}

beforeEach(async () => {
    seed = await seedLedger(db());
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('correção das pendências do Asaas', () => {
    it('lista a pendência e sugere a conta de juros que já existe no plano', async () => {
        const { titleId, pendingId } = await pendingPayment();
        const headers = await asAdmin();
        const list = await api()
            .get('/api/v1/company/integrations/asaas/pending')
            .set(headers)
            .expect(200);
        expect(list.body).toEqual([
            expect.objectContaining({
                id: pendingId,
                titleId,
                reason: 'MISSING_ROLE',
                missingRole: 'interestIncome',
                presetName: 'Preset completo',
                amount: '1025.00',
            }),
        ]);
        const options = await api()
            .get(`/api/v1/company/integrations/asaas/pending/${pendingId}/options`)
            .set(headers)
            .expect(200);
        expect(options.body.role).toBe('interestIncome');
        expect(options.body.canCreateDefault).toBe(false);
        expect(
            options.body.candidates.map((item: { accountId: string }) => item.accountId),
        ).toContain(seed.accounts.interestIncome);
    });

    it('vincular a conta reprocessa a baixa e lança o juros nela', async () => {
        const { titleId, pendingId } = await pendingPayment();
        const result = await api()
            .post(`/api/v1/company/integrations/asaas/pending/${pendingId}/resolve`)
            .set(await asAdmin())
            .send({ action: { type: 'LINK', accountId: seed.accounts.interestIncome } })
            .expect(200);
        expect(result.body).toEqual({ settled: 1, stillPending: 0 });
        const entry = await db().entry.findFirstOrThrow({ where: { titleId } });
        expect(Number(entry.interestAmount)).toBe(25);
        const journal = await journalOf(db(), 'SETTLEMENT', entry.id);
        expect(
            journal.lines.find(line => line.accountId === seed.accounts.interestIncome),
        ).toMatchObject({ credit: '25.00' });
        expect(
            await db().presetAccount.count({
                where: { presetId: seed.preset.id, role: 'interestIncome' },
            }),
        ).toBe(1);
        expect(
            await db().pendingSettlement.findUniqueOrThrow({ where: { id: pendingId } }),
        ).toMatchObject({ status: 'RESOLVED', resolvedById: expect.any(String) });
        expect((await db().title.findUniqueOrThrow({ where: { id: titleId } })).status).toBe(
            'SETTLED',
        );
    });

    it('recusa conta de outra natureza e não mexe no histórico padrão', async () => {
        const { pendingId } = await pendingPayment();
        await api()
            .post(`/api/v1/company/integrations/asaas/pending/${pendingId}/resolve`)
            .set(await asAdmin())
            .send({ action: { type: 'LINK', accountId: seed.accounts.expense } })
            .expect(400);
        expect(
            await db().presetAccount.count({
                where: { presetId: seed.preset.id, role: 'interestIncome' },
            }),
        ).toBe(0);
    });

    it('cria a conta padrão só quando não há nenhuma compatível', async () => {
        const { titleId, pendingId } = await pendingPayment();
        const headers = await asAdmin();
        const url = `/api/v1/company/integrations/asaas/pending/${pendingId}/resolve`;
        await api()
            .post(url)
            .set(headers)
            .send({ action: { type: 'CREATE_DEFAULT' } })
            .expect(400);
        await db().billingAccount.update({
            where: { id: seed.accounts.interestIncome },
            data: { isActive: false },
        });
        const result = await api()
            .post(url)
            .set(headers)
            .send({ action: { type: 'CREATE_DEFAULT' } })
            .expect(200);
        expect(result.body).toEqual({ settled: 1, stillPending: 0 });
        const created = await db().billingAccount.findFirstOrThrow({
            where: { billingPlanId: seed.plan.id, name: 'Juros recebidos', isActive: true },
        });
        expect(created).toMatchObject({ accountType: 'ANALYTIC', nature: 'REVENUE' });
        const entry = await db().entry.findFirstOrThrow({ where: { titleId } });
        const journal = await journalOf(db(), 'SETTLEMENT', entry.id);
        expect(journal.lines.find(line => line.accountId === created.id)).toMatchObject({
            credit: '25.00',
        });
    });

    it('o dono dispensa a pendência, e ela deixa de aparecer', async () => {
        const { pendingId } = await pendingPayment();
        const headers = await asAdmin();
        await api()
            .post(`/api/v1/company/integrations/asaas/pending/${pendingId}/dismiss`)
            .set(headers)
            .expect(204);
        expect(
            await db().pendingSettlement.findUniqueOrThrow({ where: { id: pendingId } }),
        ).toMatchObject({ status: 'RESOLVED', resolvedById: expect.any(String) });
        const list = await api()
            .get('/api/v1/company/integrations/asaas/pending')
            .set(headers)
            .expect(200);
        expect(list.body).toEqual([]);
        await api()
            .post(`/api/v1/company/integrations/asaas/pending/${pendingId}/dismiss`)
            .set(headers)
            .expect(404);
    });

    it('tentar de novo baixa o pagamento quando o que travava já foi resolvido', async () => {
        const { titleId, pendingId } = await pendingPayment();
        await db().presetAccount.create({
            data: {
                presetId: seed.preset.id,
                role: 'interestIncome',
                accountId: seed.accounts.interestIncome,
            },
        });
        const result = await api()
            .post(`/api/v1/company/integrations/asaas/pending/${pendingId}/retry`)
            .set(await asAdmin())
            .expect(200);
        expect(result.body).toEqual({ settled: 1, stillPending: 0 });
        expect((await db().title.findUniqueOrThrow({ where: { id: titleId } })).status).toBe(
            'SETTLED',
        );
    });

    it('só o proprietário acessa as pendências', async () => {
        await pendingPayment();
        await api()
            .get('/api/v1/company/integrations/asaas/pending')
            .set(
                await bearerWithClaims('member', {
                    kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
                }),
            )
            .set('X-Tenant-Id', seed.company.id)
            .expect(403);
    });
});
