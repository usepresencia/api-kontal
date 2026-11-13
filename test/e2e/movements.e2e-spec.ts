import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { isoDay } from '@test/e2e/support/dates.js';
import { seedLedger, titleBody } from '@test/e2e/support/ledger-fixtures.js';

const { api, db } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

beforeEach(async () => {
    seed = await seedLedger(db());
});

async function createOwner() {
    const user = await db().user.create({
        data: { firebaseUid: 'owner-uid', email: 'dono@example.test', name: 'Carlos Dono' },
    });
    await db().membership.create({
        data: { companyId: seed.company.id, userId: user.id, role: 'OWNER' },
    });
    return user;
}

const createTitle = async (overrides: Record<string, unknown>) =>
    (
        await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, overrides))
            .expect(201)
    ).body as { id: string };

const pay = async (titleId: string) =>
    api()
        .post(`/api/v1/titles/${titleId}/entries`)
        .set(await asAdmin())
        .send({
            billingAccountId: seed.accounts.bank,
            principalAmount: '300.00',
            paidAt: isoDay(-1),
            paymentMethod: 'PIX',
        })
        .expect(201);

describe('regras de aviso de movimentação', () => {
    it('semeia as quatro regras padrão e só o proprietário acessa', async () => {
        const { body } = await api()
            .get('/api/v1/company/event-rules')
            .set(await asAdmin())
            .expect(200);
        expect(
            body.map(
                (r: { kind: string; event: string; isActive: boolean }) =>
                    `${r.kind}:${r.event}:${r.isActive}`,
            ),
        ).toEqual([
            'PAYABLE:CREATED:true',
            'PAYABLE:SETTLED:true',
            'RECEIVABLE:CREATED:false',
            'RECEIVABLE:SETTLED:true',
        ]);
        const operational = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
        });
        await api()
            .get('/api/v1/company/event-rules')
            .set(operational)
            .set('X-Tenant-Id', seed.company.id)
            .expect(403);
    });

    it('liga e desliga uma regra, e recusa template sem WhatsApp conectado', async () => {
        const headers = await asAdmin();
        const [first] = (await api().get('/api/v1/company/event-rules').set(headers)).body;
        await api()
            .patch(`/api/v1/company/event-rules/${first.id}`)
            .set(headers)
            .send({ isActive: false })
            .expect(200);
        await api()
            .patch(`/api/v1/company/event-rules/${first.id}`)
            .set(headers)
            .send({ templateId: '123' })
            .expect(400);
        await api()
            .patch(`/api/v1/company/event-rules/${first.id}`)
            .set(headers)
            .send({})
            .expect(400);
    });
});

describe('aviso ao criar e ao baixar um título', () => {
    it('conta a pagar criada avisa o dono, uma única entrega por canal', async () => {
        const owner = await createOwner();
        const title = await createTitle({ type: 'EXPENSE', description: 'Aluguel' });
        const rows = await db().notificationDelivery.findMany({ where: { titleId: title.id } });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            type: 'PAYABLE_CREATED',
            channel: 'EMAIL',
            userId: owner.id,
            eventId: `${title.id}:CREATED:${owner.id}`,
        });
    });

    it('conta a receber criada não avisa o cliente com a regra padrão', async () => {
        await createOwner();
        const title = await createTitle({ type: 'INCOME' });
        expect(await db().notificationDelivery.count({ where: { titleId: title.id } })).toBe(0);
    });

    it('com a regra de criação a receber ligada, avisa o cliente pelo e-mail', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { email: 'cliente@example.test' },
        });
        const headers = await asAdmin();
        const rules = (await api().get('/api/v1/company/event-rules').set(headers)).body;
        const created = rules.find(
            (r: { kind: string; event: string }) =>
                r.kind === 'RECEIVABLE' && r.event === 'CREATED',
        );
        await api()
            .patch(`/api/v1/company/event-rules/${created.id}`)
            .set(headers)
            .send({ isActive: true })
            .expect(200);
        const title = await createTitle({ type: 'INCOME' });
        const rows = await db().notificationDelivery.findMany({ where: { titleId: title.id } });
        expect(rows.map(r => r.type)).toEqual(['RECEIVABLE_CREATED']);
        expect(rows[0]).toMatchObject({ channel: 'EMAIL', partyId: seed.party.id });
    });

    it('recebimento confirmado avisa o cliente com o valor da baixa, e cada baixa tem o seu aviso', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { email: 'cliente@example.test' },
        });
        const title = await createTitle({ type: 'INCOME' });
        await pay(title.id);
        await pay(title.id);
        const rows = await db().notificationDelivery.findMany({
            where: { titleId: title.id, type: 'RECEIVABLE_RECEIVED' },
        });
        expect(rows).toHaveLength(2);
        expect(Number(rows[0].amount)).toBe(300);
        expect(new Set(rows.map(r => r.eventId)).size).toBe(2);
    });

    it('pagamento realizado avisa o dono', async () => {
        const owner = await createOwner();
        const title = await createTitle({ type: 'EXPENSE' });
        await pay(title.id);
        const rows = await db().notificationDelivery.findMany({
            where: { titleId: title.id, type: 'PAYABLE_PAID' },
        });
        expect(rows).toHaveLength(1);
        expect(rows[0].userId).toBe(owner.id);
    });

    it('o aviso desligado pelo dono não sai', async () => {
        await createOwner();
        const headers = await asAdmin();
        const rules = (await api().get('/api/v1/company/event-rules').set(headers)).body;
        const created = rules.find(
            (r: { kind: string; event: string }) => r.kind === 'PAYABLE' && r.event === 'CREATED',
        );
        await api()
            .patch(`/api/v1/company/event-rules/${created.id}`)
            .set(headers)
            .send({ isActive: false })
            .expect(200);
        const title = await createTitle({ type: 'EXPENSE' });
        expect(await db().notificationDelivery.count({ where: { titleId: title.id } })).toBe(0);
    });
});
