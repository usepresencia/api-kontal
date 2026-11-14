import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasReconcilerService } from '@/application/asaas/asaas-reconciler.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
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

const { api, db, resolve } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

async function connect() {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const { body } = await api()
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
    return { id: body.id as string, token: register.mock.calls.at(-1)![1].token };
}

async function chargedTitle() {
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed))
        .expect(201);
    return db().titleCharge.findUniqueOrThrow({ where: { titleId: body.id } });
}

const hourAgo = () => new Date(Date.now() - 3_600_000);

beforeEach(async () => {
    seed = await seedLedger(db());
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('conferência periódica do Asaas', () => {
    it('baixa o pagamento cujo webhook se perdeu, uma única vez', async () => {
        await connect();
        const charge = await chargedTitle();
        await db().titleCharge.update({ where: { id: charge.id }, data: { createdAt: hourAgo() } });
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            billingType: 'PIX',
        });
        const reconciler = resolve(AsaasReconcilerService);
        await expect(reconciler.run(new Date())).resolves.toEqual({ checked: 1, settled: 1 });
        await reconciler.run(new Date());
        expect(await db().entry.count({ where: { titleId: charge.titleId } })).toBe(1);
        expect((await db().title.findUniqueOrThrow({ where: { id: charge.titleId } })).status).toBe(
            'SETTLED',
        );
    });

    it('cobrança recém-criada ainda não é conferida', async () => {
        await connect();
        const charge = await chargedTitle();
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            billingType: 'PIX',
        });
        await expect(resolve(AsaasReconcilerService).run(new Date())).resolves.toEqual({
            checked: 0,
            settled: 0,
        });
    });

    it('reavisa o dono a cada 24 horas enquanto a pendência estiver aberta', async () => {
        const owner = await db().user.create({
            data: { firebaseUid: 'owner-uid', email: 'dono@example.test', name: 'Carlos Dono' },
        });
        await db().membership.create({
            data: { companyId: seed.company.id, userId: owner.id, role: 'OWNER' },
        });
        const integration = await connect();
        await db().presetAccount.deleteMany({
            where: { presetId: seed.preset.id, role: 'interestIncome' },
        });
        const charge = await chargedTitle();
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            interestValue: 5,
            billingType: 'PIX',
        });
        await api()
            .post(`/api/v1/public/integrations/asaas/webhook/${integration.id}`)
            .set('asaas-access-token', integration.token)
            .send({
                id: 'evt_1',
                event: 'PAYMENT_RECEIVED',
                payment: { id: charge.asaasPaymentId },
            })
            .expect(200);
        const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId: 'evt_1' } });
        await resolve(AsaasEventProcessor).process(row.id);
        const count = () =>
            db().notification.count({ where: { userId: owner.id, type: 'SETTLEMENT_PENDING' } });
        expect(await count()).toBe(1);
        const reminders = resolve(SettlementPendingNotifierService);
        await expect(reminders.remind(new Date())).resolves.toBe(0);
        await expect(reminders.remind(new Date(Date.now() + 25 * 3_600_000))).resolves.toBe(1);
        expect(await count()).toBe(2);
    });
});

describe('prontidão do histórico padrão', () => {
    it('aponta o histórico padrão em uso que não tem a conta de juros recebidos', async () => {
        await connect();
        await chargedTitle();
        const headers = await asAdmin();
        const ready = await api()
            .get('/api/v1/company/integrations/asaas/readiness')
            .set(headers)
            .expect(200);
        expect(ready.body).toEqual([]);
        await db().presetAccount.deleteMany({
            where: { presetId: seed.preset.id, role: 'interestIncome' },
        });
        const missing = await api()
            .get('/api/v1/company/integrations/asaas/readiness')
            .set(headers)
            .expect(200);
        expect(missing.body).toEqual([
            { presetId: seed.preset.id, name: 'Preset completo', missingRoles: ['interestIncome'] },
        ]);
    });
});
