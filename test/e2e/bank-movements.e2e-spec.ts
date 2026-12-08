import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createPartyFixture, seedLedger, titleBody } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() =>
    Object.assign(process.env, {
        KONTAL_WEB_URL: 'https://app.kontal.test',
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'a'.repeat(64),
        ASAAS_SIMULATED: 'true',
    }),
);

const { api, db, resolve } = useTestApp();
const credentials = { apiKey: '$aact_hmlg_chave-de-teste-0001', environment: 'SANDBOX' } as const;
let seed: Awaited<ReturnType<typeof seedLedger>>;
let integration: { id: string; token: string };
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

async function connect(chargeByDefault = false) {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const { body } = await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            apiKey: credentials.apiKey,
            environment: 'SANDBOX',
            methods: ['PIX'],
            chargeByDefault,
            cashAccountId: seed.accounts.bank,
        })
        .expect(200);
    return { id: body.id as string, token: register.mock.calls.at(-1)![1].token };
}

async function openTitle(partyId = seed.party.id, amount = '150.00') {
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed, { partyId, amount }))
        .expect(201);
    return body.id as string;
}

/** Pagamento que só existe no Asaas: cliente com o documento dado, pago por PIX. */
async function bankOnlyPayment(document: string, value = 150) {
    const gateway = resolve(AsaasSimulatedGateway);
    const { id: customerId } = await gateway.createCustomer(credentials, {
        name: 'Pagador do banco',
        document,
        email: 'pagador@example.test',
        phone: '41999999999',
        externalReference: 'x',
    });
    const payment = await gateway.createPayment(credentials, {
        customerId,
        billingType: 'PIX',
        value,
        dueDate: '2026-12-30',
        description: 'Pagamento direto',
        externalReference: 'sem-titulo',
    });
    gateway.simulatePayment(payment.id, { billingType: 'PIX' });
    return payment.id;
}

async function receiveWebhook(paymentId: string, eventId: string) {
    await api()
        .post(`/api/v1/public/integrations/asaas/webhook/${integration.id}`)
        .set('asaas-access-token', integration.token)
        .send({ id: eventId, event: 'PAYMENT_RECEIVED', payment: { id: paymentId } })
        .expect(200);
    const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId } });
    await resolve(AsaasEventProcessor).process(row.id);
}

/** Movimentações do pagamento; o Asaas simulado é compartilhado entre os testes. */
const movementsOf = (paymentId: string) =>
    db().bankMovement.findMany({
        where: { companyId: seed.company.id, externalPaymentId: paymentId },
    });
const entries = (titleId: string) => db().entry.count({ where: { titleId } });

beforeEach(async () => {
    seed = await seedLedger(db());
    integration = await connect();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('conciliação bancária: pagamentos que só existem no Asaas', () => {
    it('o webhook concilia com o único título aberto do pagador e baixa uma vez', async () => {
        const titleId = await openTitle();
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        expect((await db().title.findUniqueOrThrow({ where: { id: titleId } })).status).toBe(
            'SETTLED',
        );
        expect(await entries(titleId)).toBe(1);
        const [movement] = await movementsOf(paymentId);
        expect(movement).toMatchObject({ status: 'CONCILIATED', titleId });
        expect(movement.entryId).not.toBeNull();
    });

    it('o mesmo pagamento no extrato depois do webhook não lança de novo', async () => {
        const titleId = await openTitle();
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        const result = await resolve(BankSyncService).run(new Date());
        expect(result.duplicates).toBeGreaterThanOrEqual(1);
        expect(await entries(titleId)).toBe(1);
        expect(await movementsOf(paymentId)).toHaveLength(1);
    });

    it('o extrato antes do webhook também baixa uma vez só', async () => {
        const titleId = await openTitle();
        const paymentId = await bankOnlyPayment(seed.party.document);
        await resolve(BankSyncService).run(new Date());
        await receiveWebhook(paymentId, 'evt_1');
        expect(await entries(titleId)).toBe(1);
        const rows = await movementsOf(paymentId);
        expect(rows).toHaveLength(1);
        expect(rows[0].status).toBe('CONCILIATED');
    });

    it('pagador que o Kontal não conhece fica pendente', async () => {
        const titleId = await openTitle();
        const paymentId = await bankOnlyPayment('11144477735');
        await receiveWebhook(paymentId, 'evt_1');
        expect(await entries(titleId)).toBe(0);
        expect((await movementsOf(paymentId))[0]).toMatchObject({
            status: 'PENDING',
            pendingReason: 'PAYER_UNKNOWN',
        });
    });

    it('dois títulos iguais do mesmo pagador ficam pendentes por ambiguidade', async () => {
        const first = await openTitle();
        const second = await openTitle();
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        expect(await entries(first)).toBe(0);
        expect(await entries(second)).toBe(0);
        expect((await movementsOf(paymentId))[0]).toMatchObject({
            status: 'PENDING',
            pendingReason: 'AMBIGUOUS',
        });
    });

    it('título de outro pagador com o mesmo valor não é baixado', async () => {
        const other = await createPartyFixture(db(), seed.company.id, seed.preset.id);
        const othersTitle = await openTitle(other.id);
        await openTitle(seed.party.id, '99.00');
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        expect(await entries(othersTitle)).toBe(0);
        expect((await movementsOf(paymentId))[0]).toMatchObject({
            status: 'PENDING',
            pendingReason: 'NO_MATCH',
        });
    });

    it('pagador sem título aberto e com histórico padrão ganha o título criado e baixado', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { defaultPresetId: seed.preset.id },
        });
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        const [movement] = await movementsOf(paymentId);
        expect(movement).toMatchObject({ status: 'CREATED', pendingReason: null });
        const title = await db().title.findUniqueOrThrow({ where: { id: movement.titleId! } });
        expect(title).toMatchObject({ partyId: seed.party.id, status: 'SETTLED' });
        expect(await entries(title.id)).toBe(1);
        expect(movement.entryId).not.toBeNull();
    });

    it('pagador sem título aberto e sem histórico padrão fica pendente com sugestões', async () => {
        await db().party.update({ where: { id: seed.party.id }, data: { defaultPresetId: null } });
        const paymentId = await bankOnlyPayment(seed.party.document);
        await receiveWebhook(paymentId, 'evt_1');
        const [movement] = await movementsOf(paymentId);
        expect(movement).toMatchObject({ status: 'PENDING', pendingReason: 'NO_DEFAULT_PRESET' });
        expect(movement.suggestions).toMatchObject({ titles: [], presets: expect.any(Array) });
        expect(await db().title.count({ where: { companyId: seed.company.id } })).toBe(0);
    });

    it('pendência avisa o dono uma vez por dia, sem título, e reavisa depois de 24 horas', async () => {
        const owner = await db().user.create({
            data: { firebaseUid: 'owner-uid', email: 'dono@example.test', name: 'Carlos Dono' },
        });
        await db().membership.create({
            data: { companyId: seed.company.id, userId: owner.id, role: 'OWNER' },
        });
        const paymentId = await bankOnlyPayment('11144477735');
        await receiveWebhook(paymentId, 'evt_1');
        const notices = () =>
            db().notification.findMany({ where: { userId: owner.id, type: 'MOVEMENT_PENDING' } });
        const [first] = await notices();
        expect(first.titleId).toBeNull();
        expect(await notices()).toHaveLength(1);
        const [row] = await movementsOf(paymentId);
        const movement = (await resolve<IBankMovementRepository>(BANK_MOVEMENT_REPOSITORY).findById(
            seed.company.id,
            row.id,
        ))!;
        const reminders = resolve(MovementPendingNotifier);
        await reminders.notify(movement);
        expect(await notices()).toHaveLength(1);
        await expect(reminders.remind(new Date())).resolves.toBe(0);
        await expect(reminders.remind(new Date(Date.now() + 25 * 3_600_000))).resolves.toBe(1);
        expect(await notices()).toHaveLength(2);
    });

    it('a sincronização grava o cursor do extrato', async () => {
        await resolve(BankSyncService).run(new Date());
        const row = await db().asaasIntegration.findUniqueOrThrow({
            where: { id: integration.id },
        });
        expect(row.statementSyncedAt).not.toBeNull();
    });
});

describe('conciliação bancária: cobrança criada pelo Kontal', () => {
    async function chargedTitle() {
        integration = await connect(true);
        const titleId = await openTitle();
        const charge = await db().titleCharge.findUniqueOrThrow({ where: { titleId } });
        resolve(AsaasSimulatedGateway).simulatePayment(charge.asaasPaymentId, {
            billingType: 'PIX',
        });
        return { titleId, paymentId: charge.asaasPaymentId };
    }

    it('o extrato depois da baixa liga-se ao lançamento, sem segundo lançamento', async () => {
        const { titleId, paymentId } = await chargedTitle();
        await receiveWebhook(paymentId, 'evt_1');
        await resolve(BankSyncService).run(new Date());
        expect(await entries(titleId)).toBe(1);
        const [movement] = await movementsOf(paymentId);
        const entry = await db().entry.findFirstOrThrow({ where: { titleId } });
        expect(movement).toMatchObject({ status: 'CONCILIATED', titleId, entryId: entry.id });
    });

    it('o extrato antes da baixa espera e a baixa por cobrança o liga ao lançamento', async () => {
        const { titleId, paymentId } = await chargedTitle();
        await resolve(BankSyncService).run(new Date());
        expect((await movementsOf(paymentId))[0].status).toBe('RECEIVED');
        await receiveWebhook(paymentId, 'evt_1');
        expect(await entries(titleId)).toBe(1);
        const [movement] = await movementsOf(paymentId);
        const entry = await db().entry.findFirstOrThrow({ where: { titleId } });
        expect(movement).toMatchObject({ status: 'CONCILIATED', titleId, entryId: entry.id });
        expect(await movementsOf(paymentId)).toHaveLength(1);
    });
});

describe('conciliação bancária: saídas a terceiros', () => {
    /** Saída por transferência no extrato simulado; o simulado é compartilhado, então filtra pelo id. */
    async function transferOut(document: string | null, value = 150) {
        const { transferId } = resolve(AsaasSimulatedGateway).simulateTransfer({
            value,
            date: new Date().toISOString().slice(0, 10),
            recipient: { name: 'Fornecedor Exemplo', document },
        });
        await resolve(BankSyncService).run(new Date());
        return db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: `ftn_${transferId}` },
        });
    }

    async function payableTitle(amount = '150.00') {
        const { body } = await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, { type: 'EXPENSE', amount }))
            .expect(201);
        return body.id as string;
    }

    it('a saída concilia com o único título a pagar do fornecedor e o baixa uma vez', async () => {
        const titleId = await payableTitle();
        const movement = await transferOut(seed.party.document);
        expect(movement).toMatchObject({ direction: 'OUT', status: 'CONCILIATED', titleId });
        expect(await entries(titleId)).toBe(1);
        expect((await db().title.findUniqueOrThrow({ where: { id: titleId } })).status).toBe(
            'SETTLED',
        );
        await resolve(BankSyncService).run(new Date());
        expect(await entries(titleId)).toBe(1);
    });

    it('fornecedor sem título a pagar e com histórico ganha o título criado e baixado', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { defaultPresetId: seed.preset.id },
        });
        const movement = await transferOut(seed.party.document);
        expect(movement.status).toBe('CREATED');
        const title = await db().title.findUniqueOrThrow({ where: { id: movement.titleId! } });
        expect(title).toMatchObject({ type: 'EXPENSE', partyId: seed.party.id, status: 'SETTLED' });
        expect(await entries(title.id)).toBe(1);
    });

    it('favorecido sem documento fica pendente e nada é criado nem baixado', async () => {
        const titleId = await payableTitle();
        const movement = await transferOut(null);
        expect(movement).toMatchObject({ status: 'PENDING', pendingReason: 'PAYER_UNKNOWN' });
        expect(await entries(titleId)).toBe(0);
        expect(await db().title.count({ where: { companyId: seed.company.id } })).toBe(1);
    });

    it('dois títulos a pagar de mesmo valor ficam pendentes por ambiguidade', async () => {
        const first = await payableTitle();
        const second = await payableTitle();
        const movement = await transferOut(seed.party.document);
        expect(movement).toMatchObject({ status: 'PENDING', pendingReason: 'AMBIGUOUS' });
        expect(await entries(first)).toBe(0);
        expect(await entries(second)).toBe(0);
    });
});

describe('conciliação bancária: tarifas', () => {
    const today = () => new Date().toISOString().slice(0, 10);

    /** Tarifa no extrato simulado; o simulado é compartilhado, então filtra pelo id da linha. */
    async function bankFee(value = 1.99) {
        const { lineId } = resolve(AsaasSimulatedGateway).simulateFee({ value, date: today() });
        await resolve(BankSyncService).run(new Date());
        return db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: lineId },
        });
    }

    const setFeeAccount = (feeAccountId: string | null) =>
        db().asaasIntegration.update({ where: { id: integration.id }, data: { feeAccountId } });
    const journals = (movementId: string) =>
        db().journalEntry.findMany({
            where: { referenceType: 'BANK_MOVEMENT', referenceId: movementId },
            include: { lines: true },
        });

    it('sem conta de tarifas a tarifa fica pendente e nada é lançado', async () => {
        const movement = await bankFee();
        expect(movement).toMatchObject({
            kind: 'FEE',
            status: 'PENDING',
            pendingReason: 'FEE_ACCOUNT_MISSING',
        });
        expect(await journals(movement.id)).toHaveLength(0);
    });

    it('com conta de tarifas lança D tarifas / C caixa uma vez e marca JOURNALED', async () => {
        await setFeeAccount(seed.accounts.expense);
        const movement = await bankFee();
        expect(movement).toMatchObject({ status: 'JOURNALED', pendingReason: null });
        const [entry] = await journals(movement.id);
        expect(entry.lines).toHaveLength(2);
        const byAccount = new Map(entry.lines.map(line => [line.accountId, line]));
        expect(Number(byAccount.get(seed.accounts.expense)!.debit)).toBe(1.99);
        expect(Number(byAccount.get(seed.accounts.bank)!.credit)).toBe(1.99);
        await resolve(BankSyncService).run(new Date());
        expect(await journals(movement.id)).toHaveLength(1);
    });

    it('a mesma tarifa chegando em paralelo gera um único lançamento', async () => {
        await setFeeAccount(seed.accounts.expense);
        const { lineId } = resolve(AsaasSimulatedGateway).simulateFee({
            value: 3.5,
            date: today(),
        });
        await Promise.all([
            resolve(BankSyncService).run(new Date()),
            resolve(BankSyncService).run(new Date()),
        ]);
        const movements = await db().bankMovement.findMany({
            where: { companyId: seed.company.id, externalId: lineId },
        });
        expect(movements).toHaveLength(1);
        expect(await journals(movements[0].id)).toHaveLength(1);
    });

    it('período fechado deixa a tarifa pendente com o motivo e sem lançamento', async () => {
        await setFeeAccount(seed.accounts.expense);
        await db().company.update({
            where: { id: seed.company.id },
            data: { closedThrough: new Date(`${today()}T00:00:00Z`) },
        });
        const movement = await bankFee();
        expect(movement).toMatchObject({ status: 'PENDING', pendingReason: 'PERIOD_CLOSED' });
        expect(await journals(movement.id)).toHaveLength(0);
    });
});

describe('conciliação bancária: transferências e estornos', () => {
    const today = () => new Date().toISOString().slice(0, 10);

    it('saída para o CNPJ da própria empresa fica pendente com contas de ativo sugeridas', async () => {
        const savings = await db().billingAccount.create({
            data: {
                billingPlanId: seed.plan.id,
                code: '1.3',
                sortKey: '1.3',
                level: 2,
                name: 'Aplicação financeira',
                accountType: 'ANALYTIC',
                nature: 'ASSET',
            },
        });
        const titleId = await openTitle();
        const { transferId } = resolve(AsaasSimulatedGateway).simulateTransfer({
            value: 150,
            date: today(),
            recipient: { name: 'Empresa', document: seed.company.cnpj },
        });
        await resolve(BankSyncService).run(new Date());
        const movement = await db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: `ftn_${transferId}` },
        });
        expect(movement).toMatchObject({
            direction: 'OUT',
            status: 'PENDING',
            pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
            titleId: null,
            entryId: null,
        });
        const accounts = (movement.suggestions as { accounts: Array<{ id: string }> }).accounts;
        expect(accounts.map(account => account.id)).toEqual([savings.id]);
        expect(await entries(titleId)).toBe(0);
        expect(await db().title.count({ where: { companyId: seed.company.id } })).toBe(1);
    });

    it('estorno fica pendente como REFUND, nada é lançado e ignorar funciona', async () => {
        const { lineId } = resolve(AsaasSimulatedGateway).simulateRefund({
            value: 80,
            date: today(),
        });
        await resolve(BankSyncService).run(new Date());
        const movement = await db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: lineId },
        });
        expect(movement).toMatchObject({ status: 'PENDING', pendingReason: 'REFUND' });
        expect(await db().journalEntry.count({ where: { companyId: seed.company.id } })).toBe(0);
        await api()
            .post(`/api/v1/company/bank-movements/${movement.id}/ignore`)
            .set(await asAdmin())
            .expect(204);
        expect(
            (await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } })).status,
        ).toBe('IGNORED');
    });
});
