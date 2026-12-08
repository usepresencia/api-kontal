import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { targetExpiration } from '@/domain/reminders/reminder-rule.js';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger, titleBody } from '@test/e2e/support/ledger-fixtures.js';

const { mail } = vi.hoisted(() => ({ mail: { send: vi.fn() } }));
vi.hoisted(() =>
    Object.assign(process.env, {
        KONTAL_WEB_URL: 'https://app.kontal.test',
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'a'.repeat(64),
        ASAAS_SIMULATED: 'true',
    }),
);
vi.mock('@/infrastructure/notifications/mailtrap-email.transport.js', () => ({
    MailtrapEmailTransport: class {
        assertReady() {}
        send = mail.send;
    },
}));

const { api, db, resolve } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });
const dayOf = (rule: { timing: 'BEFORE' | 'ON_DUE' | 'AFTER'; days: number }) =>
    targetExpiration(rule, new Date()).toISOString().slice(0, 10);

beforeEach(async () => {
    vi.resetAllMocks();
    mail.send.mockResolvedValue(undefined);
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

async function createTitle(overrides: Record<string, unknown>) {
    return (
        await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, overrides))
            .expect(201)
    ).body as { id: string };
}

describe('regras de lembrete', () => {
    it('semeia o padrão e só o proprietário acessa', async () => {
        const { body } = await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin())
            .expect(200);
        expect(body).toHaveLength(5);
        expect(body.filter((r: { kind: string }) => r.kind === 'PAYABLE')).toHaveLength(2);
        const operational = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: seed.company.id, role: 'OPERATIONAL' }],
        });
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(operational)
            .set('X-Tenant-Id', seed.company.id)
            .expect(403);
    });

    it('limita a cinco regras por tipo e recusa repetida e dias inválidos', async () => {
        const headers = await asAdmin();
        const post = (body: Record<string, unknown>) =>
            api().post('/api/v1/company/reminder-rules').set(headers).send(body);
        await post({ kind: 'PAYABLE', timing: 'BEFORE', days: 5 }).expect(201);
        await post({ kind: 'PAYABLE', timing: 'BEFORE', days: 6 }).expect(201);
        await post({ kind: 'PAYABLE', timing: 'AFTER', days: 2 }).expect(201);
        await post({ kind: 'PAYABLE', timing: 'AFTER', days: 4 }).expect(400);
        await post({ kind: 'RECEIVABLE', timing: 'BEFORE', days: 3 }).expect(409);
        await post({ kind: 'RECEIVABLE', timing: 'BEFORE', days: 31 }).expect(400);
        await post({ kind: 'RECEIVABLE', timing: 'ON_DUE', days: 2 }).expect(400);
    });

    it('recusa template quando o WhatsApp não está conectado', async () => {
        const headers = await asAdmin();
        const [first] = (await api().get('/api/v1/company/reminder-rules').set(headers)).body;
        await api()
            .patch(`/api/v1/company/reminder-rules/${first.id}`)
            .set(headers)
            .send({ templateId: '123456' })
            .expect(400);
        await api()
            .patch(`/api/v1/company/reminder-rules/${first.id}`)
            .set(headers)
            .send({ templateId: null })
            .expect(200);
    });

    it('não altera regra de outra empresa', async () => {
        const other = await seedLedger(db(), { name: 'Outra' });
        const otherRules = (
            await api()
                .get('/api/v1/company/reminder-rules')
                .set({ ...(await bearer('admin')), 'X-Tenant-Id': other.company.id })
        ).body;
        await api()
            .patch(`/api/v1/company/reminder-rules/${otherRules[0].id}`)
            .set(await asAdmin())
            .send({ isActive: false })
            .expect(404);
    });
});

describe('lembretes de conta a pagar ao dono', () => {
    it('cria o envio e a notificação uma só vez, mesmo rodando duas vezes', async () => {
        const owner = await createOwner();
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'EXPENSE',
            description: 'Aluguel',
            expirationDate: dayOf({ timing: 'BEFORE', days: 3 }),
        });
        const scheduler = resolve(ReminderSchedulerService);
        await scheduler.run(new Date());
        await scheduler.run(new Date());
        const deliveries = await db().notificationDelivery.findMany({
            where: { companyId: seed.company.id, titleId: title.id, type: 'PAYABLE_DUE' },
        });
        expect(deliveries).toHaveLength(1);
        expect(deliveries[0]).toMatchObject({
            channel: 'EMAIL',
            type: 'PAYABLE_DUE',
            userId: owner.id,
            eventId: `${title.id}:BEFORE:3:${owner.id}`,
        });
        expect(
            await db().notification.count({
                where: {
                    companyId: seed.company.id,
                    userId: owner.id,
                    type: 'PAYABLE_DUE',
                    titleId: title.id,
                },
            }),
        ).toBe(1);
    });

    it('cancela o envio quando o título foi pago antes de sair', async () => {
        await createOwner();
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'EXPENSE',
            amount: '500.00',
            expirationDate: dayOf({ timing: 'BEFORE', days: 3 }),
        });
        await resolve(ReminderSchedulerService).run(new Date());
        await db().title.update({
            where: { id: title.id },
            data: { status: 'SETTLED', settledAmount: '500.00' },
        });
        const delivery = await db().notificationDelivery.findFirstOrThrow({
            where: { titleId: title.id, type: 'PAYABLE_DUE' },
        });
        await resolve(MessageDeliveryService).deliver(delivery.id);
        expect(
            (await db().notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } }))
                .status,
        ).toBe('CANCELLED');
        expect(mail.send).not.toHaveBeenCalled();
    });

    it('não lembra título que vence em outro dia', async () => {
        await createOwner();
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'EXPENSE',
            expirationDate: dayOf({ timing: 'BEFORE', days: 10 }),
        });
        await resolve(ReminderSchedulerService).run(new Date());
        expect(
            await db().notificationDelivery.count({
                where: { titleId: title.id, type: { in: ['PAYABLE_DUE', 'PAYABLE_OVERDUE'] } },
            }),
        ).toBe(0);
    });
});

describe('lembretes de conta a receber à contraparte', () => {
    beforeEach(async () => {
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
    });

    it('envia por e-mail com o link de descadastro quando há e-mail e consentimento presumido', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { email: 'cliente@example.test' },
        });
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'INCOME',
            description: 'Mensalidade',
            expirationDate: dayOf({ timing: 'BEFORE', days: 3 }),
        });
        await resolve(ReminderSchedulerService).run(new Date());
        const delivery = await db().notificationDelivery.findFirstOrThrow({
            where: { titleId: title.id },
        });
        expect(delivery).toMatchObject({ channel: 'EMAIL', partyId: seed.party.id });
        await resolve(MessageDeliveryService).deliver(delivery.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'cliente@example.test',
                text: expect.stringContaining('https://app.kontal.test/descadastro?token='),
                headers: expect.objectContaining({ 'List-Unsubscribe-Post': expect.any(String) }),
            }),
        );
        expect(
            (await db().notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } }))
                .status,
        ).toBe('SENT');
    });

    it('sem e-mail nem telefone grava "Sem canal" e nada é enviado', async () => {
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'INCOME',
            expirationDate: dayOf({ timing: 'BEFORE', days: 3 }),
        });
        await resolve(ReminderSchedulerService).run(new Date());
        const rows = await db().notificationDelivery.findMany({ where: { titleId: title.id } });
        expect(rows).toHaveLength(1);
        expect(rows[0].status).toBe('NO_CHANNEL');
        expect(mail.send).not.toHaveBeenCalled();
        const history = await api()
            .get('/api/v1/company/reminder-deliveries?status=NO_CHANNEL')
            .set(await asAdmin())
            .expect(200);
        expect(history.body.total).toBe(1);
        expect(history.body.items[0].status).toBe('NO_CHANNEL');
    });

    it('e-mail descadastrado não recebe nem cria envio por e-mail', async () => {
        await db().party.update({
            where: { id: seed.party.id },
            data: { email: 'cliente@example.test' },
        });
        await db().partyConsent.create({
            data: {
                partyId: seed.party.id,
                channel: 'EMAIL',
                status: 'OPTED_OUT',
                source: 'LINK',
            },
        });
        await api()
            .get('/api/v1/company/reminder-rules')
            .set(await asAdmin());
        const title = await createTitle({
            type: 'INCOME',
            expirationDate: dayOf({ timing: 'BEFORE', days: 3 }),
        });
        await resolve(ReminderSchedulerService).run(new Date());
        const rows = await db().notificationDelivery.findMany({ where: { titleId: title.id } });
        expect(rows.map(r => r.status)).toEqual(['NO_CHANNEL']);
    });
});
