import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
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
const credentials = { apiKey: '$aact_hmlg_chave-de-teste-0001', environment: 'SANDBOX' } as const;
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });
const url = (path = '') => `/api/v1/company/bank-movements${path}`;

/** Pagamento de um pagador desconhecido: vira uma pendência PAYER_UNKNOWN. */
async function pendingMovement(eventId: string) {
    const register = vi.spyOn(resolve(AsaasSimulatedGateway), 'registerWebhook');
    const { body } = await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            ...credentials,
            methods: ['PIX'],
            chargeByDefault: false,
            cashAccountId: seed.accounts.bank,
        })
        .expect(200);
    const token = register.mock.calls.at(-1)![1].token;
    const gateway = resolve(AsaasSimulatedGateway);
    const { id: customerId } = await gateway.createCustomer(credentials, {
        name: 'Pagador do banco',
        document: '11144477735',
        email: 'pagador@example.test',
        phone: '41999999999',
        externalReference: 'x',
    });
    const payment = await gateway.createPayment(credentials, {
        customerId,
        billingType: 'PIX',
        value: 150,
        dueDate: '2026-12-30',
        description: 'Pagamento direto',
        externalReference: eventId,
    });
    gateway.simulatePayment(payment.id, { billingType: 'PIX' });
    await api()
        .post(`/api/v1/public/integrations/asaas/webhook/${body.id}`)
        .set('asaas-access-token', token)
        .send({ id: eventId, event: 'PAYMENT_RECEIVED', payment: { id: payment.id } })
        .expect(200);
    const row = await db().asaasWebhookEvent.findFirstOrThrow({ where: { eventId } });
    await resolve(AsaasEventProcessor).process(row.id);
    return db().bankMovement.findFirstOrThrow({
        where: { companyId: seed.company.id, externalPaymentId: payment.id },
    });
}

async function openTitle(amount = '150.00') {
    const { body } = await api()
        .post('/api/v1/titles')
        .set(await asAdmin())
        .send(titleBody(seed, { amount }))
        .expect(201);
    return body.id as string;
}

const entries = (titleId: string) => db().entry.count({ where: { titleId } });

beforeEach(async () => {
    seed = await seedLedger(db());
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('API das movimentações pendentes', () => {
    it('quem não é dono recebe 403', async () => {
        await api()
            .get(url())
            .set(
                await bearerWithClaims('member', {
                    kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
                }),
            )
            .set('X-Tenant-Id', seed.company.id)
            .expect(403);
    });

    it('lista a pendência com as sugestões', async () => {
        const movement = await pendingMovement('evt_1');
        const { body } = await api()
            .get(url())
            .set(await asAdmin())
            .expect(200);
        expect(body).toHaveLength(1);
        expect(body[0]).toMatchObject({
            id: movement.id,
            amount: '150.00',
            pendingReason: 'PAYER_UNKNOWN',
            suggestions: { titles: [], presets: expect.any(Array) },
        });
    });

    it('movimentação inexistente responde 404', async () => {
        await api()
            .post(url('/6f1d3a52-8e0a-4b6c-9a44-0c1f7f0d2b11/ignore'))
            .set(await asAdmin())
            .expect(404);
    });

    it('vincular baixa o título de saldo igual uma vez; a segunda tentativa é 409', async () => {
        const movement = await pendingMovement('evt_1');
        const titleId = await openTitle();
        await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId })
            .expect(200);
        expect(await entries(titleId)).toBe(1);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row).toMatchObject({ status: 'CONCILIATED', titleId });
        expect(row.resolvedById).not.toBeNull();
        expect(row.resolvedAt).not.toBeNull();
        const again = await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId })
            .expect(409);
        expect(again.body.code).toBe('BANK_MOVEMENT_NOT_PENDING');
        expect(await entries(titleId)).toBe(1);
    });

    it('vincular título de saldo diferente é 422 e a pendência continua', async () => {
        const movement = await pendingMovement('evt_1');
        const titleId = await openTitle('99.00');
        await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId })
            .expect(422);
        expect(await entries(titleId)).toBe(0);
        expect(
            (await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } })).status,
        ).toBe('PENDING');
    });

    it('criar título cria e baixa com o cliente e o histórico escolhidos', async () => {
        const movement = await pendingMovement('evt_1');
        await api()
            .post(url(`/${movement.id}/create-title`))
            .set(await asAdmin())
            .send({ partyId: seed.party.id, presetId: seed.preset.id })
            .expect(200);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row).toMatchObject({ status: 'CREATED' });
        const title = await db().title.findUniqueOrThrow({ where: { id: row.titleId! } });
        expect(title).toMatchObject({ partyId: seed.party.id, status: 'SETTLED' });
        await api()
            .post(url(`/${movement.id}/create-title`))
            .set(await asAdmin())
            .send({ partyId: seed.party.id, presetId: seed.preset.id })
            .expect(409);
        expect(await db().title.count({ where: { companyId: seed.company.id } })).toBe(1);
    });

    it('ignorar registra quem decidiu; a segunda tentativa é 409', async () => {
        const movement = await pendingMovement('evt_1');
        await api()
            .post(url(`/${movement.id}/ignore`))
            .set(await asAdmin())
            .expect(204);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row.status).toBe('IGNORED');
        expect(row.resolvedById).not.toBeNull();
        await api()
            .post(url(`/${movement.id}/ignore`))
            .set(await asAdmin())
            .expect(409);
        const { body } = await api()
            .get(url())
            .set(await asAdmin())
            .expect(200);
        expect(body).toHaveLength(0);
    });
});

describe('API das movimentações pendentes: saídas', () => {
    /** Saída sem favorecido identificado: vira pendência PAYER_UNKNOWN. */
    async function pendingOut() {
        await pendingMovement('evt_in');
        const { transferId } = resolve(AsaasSimulatedGateway).simulateTransfer({
            value: 150,
            date: new Date().toISOString().slice(0, 10),
            recipient: { name: 'Fornecedor Exemplo', document: null },
        });
        await resolve(BankSyncService).run(new Date());
        return db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: `ftn_${transferId}` },
        });
    }

    async function payableTitle() {
        const { body } = await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, { type: 'EXPENSE', amount: '150.00' }))
            .expect(201);
        return body.id as string;
    }

    it('vincular baixa o título a pagar uma vez, e título a receber é recusado', async () => {
        const movement = await pendingOut();
        const receivable = await openTitle();
        await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId: receivable })
            .expect(404);
        const titleId = await payableTitle();
        await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId })
            .expect(200);
        expect(await entries(titleId)).toBe(1);
        expect(await entries(receivable)).toBe(0);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row).toMatchObject({ status: 'CONCILIATED', titleId });
        await api()
            .post(url(`/${movement.id}/link-title`))
            .set(await asAdmin())
            .send({ titleId })
            .expect(409);
        expect(await entries(titleId)).toBe(1);
    });

    it('criar título numa saída cria o título a pagar, baixa e responde 409 na repetição', async () => {
        const movement = await pendingOut();
        await api()
            .post(url(`/${movement.id}/create-title`))
            .set(await asAdmin())
            .send({ partyId: seed.party.id, presetId: seed.preset.id })
            .expect(200);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row.status).toBe('CREATED');
        const title = await db().title.findUniqueOrThrow({ where: { id: row.titleId! } });
        expect(title).toMatchObject({ type: 'EXPENSE', status: 'SETTLED' });
        await api()
            .post(url(`/${movement.id}/create-title`))
            .set(await asAdmin())
            .send({ partyId: seed.party.id, presetId: seed.preset.id })
            .expect(409);
    });
});

describe('API das movimentações pendentes: tarifas', () => {
    const today = () => new Date().toISOString().slice(0, 10);
    const integrationUrl = '/api/v1/company/integrations/asaas';
    const setFeeAccount = async (feeAccountId: string | null) =>
        api()
            .patch(integrationUrl)
            .set(await asAdmin())
            .send({ feeAccountId })
            .expect(200);
    const journals = (movementId: string) =>
        db().journalEntry.count({
            where: { referenceType: 'BANK_MOVEMENT', referenceId: movementId },
        });

    /** Tarifa no extrato simulado, lida pela sincronização; filtra pelo id da linha. */
    async function bankFee(value: number) {
        const { lineId } = resolve(AsaasSimulatedGateway).simulateFee({ value, date: today() });
        await resolve(BankSyncService).run(new Date());
        return db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: lineId },
        });
    }

    it('configurar a conta de tarifas lança as paradas uma vez e reconfigurar não duplica', async () => {
        await pendingMovement('evt_in');
        const first = await bankFee(1.99);
        const second = await bankFee(2.5);
        expect(first).toMatchObject({ status: 'PENDING', pendingReason: 'FEE_ACCOUNT_MISSING' });
        await setFeeAccount(seed.accounts.expense);
        for (const movement of [first, second]) {
            const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
            expect(row).toMatchObject({ status: 'JOURNALED', pendingReason: null });
            expect(await journals(movement.id)).toBe(1);
        }
        await setFeeAccount(null);
        await setFeeAccount(seed.accounts.expense);
        expect(await journals(first.id)).toBe(1);
        expect(await journals(second.id)).toBe(1);
    });

    it('register-fee exige a conta, respeita o período fechado e lança uma vez depois de reabrir', async () => {
        await pendingMovement('evt_in');
        const { transferId } = resolve(AsaasSimulatedGateway).simulateTransfer({
            value: 8,
            date: today(),
            recipient: { name: 'Banco', document: null },
        });
        await resolve(BankSyncService).run(new Date());
        const movement = await db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: `ftn_${transferId}` },
        });
        const register = async () =>
            api()
                .post(url(`/${movement.id}/register-fee`))
                .set(await asAdmin());
        const noAccount = await register().then(res => res);
        expect(noAccount.status).toBe(400);
        expect(noAccount.body.code).toBe('ASAAS_ACCOUNT_INVALID');
        await setFeeAccount(seed.accounts.expense);
        await db().company.update({
            where: { id: seed.company.id },
            data: { closedThrough: new Date(`${today()}T00:00:00Z`) },
        });
        const closed = await register();
        expect(closed.status).toBe(409);
        expect(closed.body.code).toBe('PERIOD_CLOSED');
        expect(await journals(movement.id)).toBe(0);
        expect(
            (await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } })).status,
        ).toBe('PENDING');
        await db().company.update({
            where: { id: seed.company.id },
            data: { closedThrough: null },
        });
        expect((await register()).status).toBe(204);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row.status).toBe('JOURNALED');
        expect(row.resolvedById).not.toBeNull();
        expect(await journals(movement.id)).toBe(1);
        expect((await register()).status).toBe(409);
        expect(await journals(movement.id)).toBe(1);
    });
});

describe('API de pendências: registrar como transferência', () => {
    const today = () => new Date().toISOString().slice(0, 10);
    const journals = (movementId: string) =>
        db().journalEntry.count({
            where: { referenceType: 'BANK_MOVEMENT', referenceId: movementId },
        });

    /** Saída para o CNPJ da própria empresa, pendente como transferência; liga a conexão antes. */
    async function pendingTransfer() {
        await pendingMovement('evt_in');
        const { transferId } = resolve(AsaasSimulatedGateway).simulateTransfer({
            value: 300,
            date: today(),
            recipient: { name: 'Empresa', document: seed.company.cnpj },
        });
        await resolve(BankSyncService).run(new Date());
        return db().bankMovement.findFirstOrThrow({
            where: { companyId: seed.company.id, externalId: `ftn_${transferId}` },
        });
    }

    const register = async (movementId: string, accountId: string) =>
        api()
            .post(url(`/${movementId}/register-transfer`))
            .set(await asAdmin())
            .send({ accountId });

    it('lança D conta escolhida / C caixa uma vez e a repetição responde 409', async () => {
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
        const movement = await pendingTransfer();
        expect(movement.pendingReason).toBe('TRANSFER_ACCOUNT_NEEDED');
        expect((await register(movement.id, savings.id)).status).toBe(204);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row).toMatchObject({
            status: 'JOURNALED',
            transferAccountId: savings.id,
            pendingReason: null,
        });
        expect(row.resolvedById).not.toBeNull();
        expect(row.journalId).not.toBeNull();
        const lines = await db().journalLine.findMany({
            where: { journalEntryId: row.journalId! },
        });
        expect(
            lines.map(line => [line.accountId, Number(line.debit), Number(line.credit)]),
        ).toEqual(
            expect.arrayContaining([
                [savings.id, 300, 0],
                [seed.accounts.bank, 0, 300],
            ]),
        );
        expect((await register(movement.id, savings.id)).status).toBe(409);
        expect(await journals(movement.id)).toBe(1);
    });

    it('conta do caixa, de despesa e de controle são recusadas e a pendência continua', async () => {
        const movement = await pendingTransfer();
        const expense = await register(movement.id, seed.accounts.expense);
        expect(expense.status).toBe(400);
        expect(expense.body.code).toBe('ASAAS_ACCOUNT_INVALID');
        const cash = await register(movement.id, seed.accounts.bank);
        expect(cash.status).toBe(400);
        expect(cash.body.code).toBe('ASAAS_ACCOUNT_INVALID');
        expect((await register(movement.id, seed.accounts.receivable)).status).toBe(400);
        expect(await journals(movement.id)).toBe(0);
        const row = await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } });
        expect(row).toMatchObject({ status: 'PENDING', transferAccountId: null });
    });

    it('período fechado responde 409 e mantém a pendência', async () => {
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
        const movement = await pendingTransfer();
        await db().company.update({
            where: { id: seed.company.id },
            data: { closedThrough: new Date(`${today()}T00:00:00Z`) },
        });
        const closed = await register(movement.id, savings.id);
        expect(closed.status).toBe(409);
        expect(closed.body.code).toBe('PERIOD_CLOSED');
        expect(await journals(movement.id)).toBe(0);
        expect(
            await db().bankMovement.findUniqueOrThrow({ where: { id: movement.id } }),
        ).toMatchObject({ status: 'PENDING', transferAccountId: null });
    });

    it('corpo sem accountId válido responde 400', async () => {
        const movement = await pendingTransfer();
        const res = await api()
            .post(url(`/${movement.id}/register-transfer`))
            .set(await asAdmin())
            .send({ accountId: 'nao-e-uuid' });
        expect(res.status).toBe(400);
    });
});
