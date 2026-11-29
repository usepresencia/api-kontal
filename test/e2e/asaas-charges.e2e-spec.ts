import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { isoDay } from '@test/e2e/support/dates.js';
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

async function connect(overrides: Record<string, unknown> = {}) {
    await api()
        .post('/api/v1/company/integrations/asaas')
        .set(await asAdmin())
        .send({
            apiKey: '$aact_hmlg_chave-de-teste-0001',
            environment: 'SANDBOX',
            methods: ['PIX', 'BOLETO'],
            chargeByDefault: true,
            cashAccountId: seed.accounts.bank,
            ...overrides,
        })
        .expect(200);
}

async function createTitle(overrides: Record<string, unknown> = {}) {
    return (
        await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, overrides))
            .expect(201)
    ).body as { id: string };
}

const chargeOf = (titleId: string) => db().titleCharge.findUnique({ where: { titleId } });

beforeEach(async () => {
    seed = await seedLedger(db());
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('cobrança do título no Asaas', () => {
    it('título a receber gera a cobrança quando a integração gera por padrão', async () => {
        await connect();
        const title = await createTitle();
        const charge = await chargeOf(title.id);
        expect(charge).toMatchObject({ status: 'PENDING', methods: ['PIX', 'BOLETO'] });
        expect(Number(charge!.amount)).toBe(1000);
        const { body } = await api()
            .get(`/api/v1/titles/${title.id}/charge`)
            .set(await asAdmin())
            .expect(200);
        expect(body.charge.link).toBe(`https://app.kontal.test/pagar/${charge!.publicToken}`);
    });

    it('cobrança pedida que não pôde sair avisa o motivo, sem desfazer o título', async () => {
        await connect({ methods: ['PIX', 'BOLETO'] });
        const { body } = await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, { charge: { enabled: true, methods: ['CREDIT_CARD'] } }))
            .expect(201);
        expect(body.chargeWarning).toMatch(/meios de pagamento/);
        expect(await chargeOf(body.id as string)).toBeNull();
        expect(await db().title.count({ where: { id: body.id } })).toBe(1);
    });

    it('conta a pagar e pedido desligado não geram cobrança', async () => {
        await connect();
        const payable = await createTitle({ type: 'EXPENSE' });
        const off = await createTitle({ charge: { enabled: false } });
        expect(await chargeOf(payable.id)).toBeNull();
        expect(await chargeOf(off.id)).toBeNull();
    });

    it('sem integração o título é criado normalmente', async () => {
        const title = await createTitle();
        expect(await chargeOf(title.id)).toBeNull();
    });

    it('o pedido do formulário vale mesmo com o padrão desligado, com meio restrito', async () => {
        await connect({ chargeByDefault: false });
        const title = await createTitle({ charge: { enabled: true, methods: ['BOLETO'] } });
        expect(await chargeOf(title.id)).toMatchObject({ billingType: 'BOLETO' });
    });

    it('falha do Asaas não derruba a criação do título', async () => {
        await connect();
        vi.spyOn(resolve(AsaasSimulatedGateway), 'createPayment').mockRejectedValueOnce(
            new Error('Asaas fora do ar'),
        );
        const title = await createTitle();
        expect(await chargeOf(title.id)).toBeNull();
        expect(await db().title.count({ where: { id: title.id } })).toBe(1);
    });

    it('baixa manual cancela a cobrança no Asaas', async () => {
        await connect();
        const title = await createTitle();
        const cancel = vi.spyOn(resolve(AsaasSimulatedGateway), 'cancelPayment');
        await api()
            .post(`/api/v1/titles/${title.id}/entries`)
            .set(await asAdmin())
            .send({
                billingAccountId: seed.accounts.bank,
                principalAmount: '1000.00',
                paidAt: isoDay(-1),
                paymentMethod: 'CASH',
            })
            .expect(201);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect((await chargeOf(title.id))!.status).toBe('CANCELLED');
    });

    it('baixa parcial reemite a cobrança com o saldo e mantém o link', async () => {
        await connect();
        const title = await createTitle();
        const before = (await chargeOf(title.id))!;
        await api()
            .post(`/api/v1/titles/${title.id}/entries`)
            .set(await asAdmin())
            .send({
                billingAccountId: seed.accounts.bank,
                principalAmount: '400.00',
                paidAt: isoDay(-1),
                paymentMethod: 'CASH',
            })
            .expect(201);
        const after = (await chargeOf(title.id))!;
        expect(after.publicToken).toBe(before.publicToken);
        expect(after.asaasPaymentId).not.toBe(before.asaasPaymentId);
        expect(Number(after.amount)).toBe(600);
        expect(after.status).toBe('PENDING');
    });

    it('excluir o título cancela a cobrança no Asaas', async () => {
        await connect();
        const title = await createTitle();
        const cancel = vi.spyOn(resolve(AsaasSimulatedGateway), 'cancelPayment');
        await api()
            .delete(`/api/v1/titles/${title.id}`)
            .set(await asAdmin())
            .expect(204);
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(await chargeOf(title.id)).toBeNull();
    });

    it('cria e cancela a cobrança pelos endpoints do título', async () => {
        await connect({ chargeByDefault: false });
        const title = await createTitle();
        const headers = await asAdmin();
        await api().post(`/api/v1/titles/${title.id}/charge`).set(headers).send({}).expect(201);
        await api().delete(`/api/v1/titles/${title.id}/charge`).set(headers).expect(204);
        expect((await chargeOf(title.id))!.status).toBe('CANCELLED');
    });
});

describe('opções de cobrança do formulário de título', () => {
    it('quem escreve no financeiro vê os meios e o padrão, sem dados da conta', async () => {
        const operational = async () => ({
            ...(await bearerWithClaims('member', {
                kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
            })),
            'X-Tenant-Id': seed.company.id,
        });
        const before = await api()
            .get('/api/v1/company/charge-options')
            .set(await operational())
            .expect(200);
        expect(before.body).toEqual({ enabled: false, methods: [], chargeByDefault: false });
        await connect({ methods: ['PIX', 'CREDIT_CARD'] });
        const after = await api()
            .get('/api/v1/company/charge-options')
            .set(await operational())
            .expect(200);
        expect(after.body).toEqual({
            enabled: true,
            methods: ['PIX', 'CREDIT_CARD'],
            chargeByDefault: true,
        });
    });
});
