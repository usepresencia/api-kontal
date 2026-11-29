import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { isoDay } from '@test/e2e/support/dates.js';
import {
    expectLedgerReconciled,
    journalOf,
    seedLedger,
    titleBody,
} from '@test/e2e/support/ledger-fixtures.js';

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

async function connect() {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const { body } = await api()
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
    integration = { id: body.id, token: register.mock.calls.at(-1)![1].token };
}

async function chargedTitle() {
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed, { expirationDate: isoDay(-2) }))
        .expect(201);
    const charge = await db().titleCharge.findUniqueOrThrow({ where: { titleId: body.id } });
    return { titleId: body.id as string, charge };
}

/** O Asaas avisa o pagamento: chega o webhook e a fila processa o evento. */
async function receive(paymentId: string, eventId = 'evt_1') {
    await api()
        .post(`/api/v1/public/integrations/asaas/webhook/${integration.id}`)
        .set('asaas-access-token', integration.token)
        .send({ id: eventId, event: 'PAYMENT_RECEIVED', payment: { id: paymentId } })
        .expect(200);
    const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId } });
    await resolve(AsaasEventProcessor).process(row.id);
    return row;
}

beforeEach(async () => {
    seed = await seedLedger(db());
    await connect();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('baixa automática do Asaas', () => {
    it('pagamento com juros baixa o título e lança cada parte na sua conta', async () => {
        const { titleId, charge } = await chargedTitle();
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            interestValue: 32.5,
            billingType: 'BOLETO',
        });
        await receive(charge.asaasPaymentId);
        const title = await db().title.findUniqueOrThrow({ where: { id: titleId } });
        expect(title.status).toBe('SETTLED');
        const entry = await db().entry.findFirstOrThrow({ where: { titleId } });
        expect(entry).toMatchObject({
            billingAccountId: seed.accounts.bank,
            paymentMethod: 'BOLETO',
        });
        expect(Number(entry.principalAmount)).toBe(1000);
        expect(Number(entry.interestAmount)).toBe(32.5);
        const journal = await journalOf(db(), 'SETTLEMENT', entry.id);
        expect(journal.total).toBe('1032.50');
        expect(
            journal.lines.find(line => line.accountId === seed.accounts.interestIncome),
        ).toMatchObject({
            credit: '32.50',
        });
        expect(journal.lines.find(line => line.accountId === seed.accounts.bank)).toMatchObject({
            debit: '1032.50',
        });
        const after = await db().titleCharge.findUniqueOrThrow({ where: { id: charge.id } });
        expect(after).toMatchObject({
            status: 'RECEIVED',
            settledEntryId: entry.id,
            paidMethod: 'BOLETO',
        });
        await expectLedgerReconciled(db(), seed.company.id);
    });

    it('o mesmo pagamento avisado de novo não baixa duas vezes', async () => {
        const { titleId, charge } = await chargedTitle();
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            billingType: 'PIX',
        });
        await receive(charge.asaasPaymentId, 'evt_1');
        await receive(charge.asaasPaymentId, 'evt_2');
        const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId: 'evt_1' } });
        await db().asaasWebhookEvent.update({ where: { id: row.id }, data: { processedAt: null } });
        await resolve(AsaasEventProcessor).process(row.id);
        expect(await db().entry.count({ where: { titleId } })).toBe(1);
    });

    it('sem a conta de juros no histórico padrão não lança nada e avisa o dono', async () => {
        const owner = await db().user.create({
            data: { firebaseUid: 'owner-uid', email: 'dono@example.test', name: 'Carlos Dono' },
        });
        await db().membership.create({
            data: { companyId: seed.company.id, userId: owner.id, role: 'OWNER' },
        });
        await db().presetAccount.deleteMany({
            where: { presetId: seed.preset.id, role: 'interestIncome' },
        });
        const { titleId, charge } = await chargedTitle();
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            interestValue: 10,
            billingType: 'PIX',
        });
        await receive(charge.asaasPaymentId);
        expect(await db().entry.count({ where: { titleId } })).toBe(0);
        expect((await db().title.findUniqueOrThrow({ where: { id: titleId } })).status).toBe(
            'OPEN',
        );
        const pending = await db().pendingSettlement.findFirstOrThrow({ where: { titleId } });
        expect(pending).toMatchObject({
            reason: 'MISSING_ROLE',
            missingRole: 'interestIncome',
            status: 'OPEN',
        });
        const notification = await db().notification.findFirstOrThrow({
            where: { userId: owner.id, type: 'SETTLEMENT_PENDING' },
        });
        expect(notification.titleId).toBe(titleId);
        expect(
            await db().titleCharge.findUniqueOrThrow({ where: { id: charge.id } }),
        ).toMatchObject({ settledEntryId: null });
    });

    it('pagamento em título já baixado à mão vira pendência, sem segunda baixa', async () => {
        const { titleId, charge } = await chargedTitle();
        const gateway = resolve(AsaasSimulatedGateway);
        vi.spyOn(gateway, 'cancelPayment').mockRejectedValueOnce(new Error('Asaas fora do ar'));
        await api()
            .post(`/api/v1/titles/${titleId}/entries`)
            .set(await asAdmin())
            .send({
                billingAccountId: seed.accounts.bank,
                principalAmount: '1000.00',
                paidAt: isoDay(-1),
                paymentMethod: 'CASH',
            })
            .expect(201);
        gateway.simulatePayment(charge.asaasPaymentId, { billingType: 'PIX' });
        await receive(charge.asaasPaymentId);
        expect(await db().entry.count({ where: { titleId } })).toBe(1);
        expect(await db().pendingSettlement.findFirstOrThrow({ where: { titleId } })).toMatchObject(
            { reason: 'TITLE_NOT_OPEN' },
        );
    });

    it('evento de pagamento que o Kontal não conhece é encerrado sem erro', async () => {
        const row = await receive('pay_de_outra_origem');
        expect(
            (await db().asaasWebhookEvent.findUniqueOrThrow({ where: { id: row.id } })).processedAt,
        ).not.toBeNull();
    });
});
