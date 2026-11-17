import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { targetExpiration } from '@/domain/reminders/reminder-rule.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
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
const dayOf = (days: number) =>
    targetExpiration({ timing: 'BEFORE', days }, new Date()).toISOString().slice(0, 10);

beforeEach(async () => {
    vi.resetAllMocks();
    mail.send.mockResolvedValue(undefined);
    seed = await seedLedger(db());
    await db().party.update({
        where: { id: seed.party.id },
        data: { email: 'cliente@example.test' },
    });
    await api()
        .get('/api/v1/company/reminder-rules')
        .set(await asAdmin());
});

async function createTitle() {
    return (
        await api()
            .post('/api/v1/titles')
            .set(await asAdmin())
            .send(titleBody(seed, { type: 'INCOME', expirationDate: dayOf(3) }))
            .expect(201)
    ).body as { id: string };
}

async function sendReminder(titleId: string) {
    await resolve(ReminderSchedulerService).run(new Date());
    const delivery = await db().notificationDelivery.findFirstOrThrow({
        where: { titleId, channel: 'EMAIL', type: 'RECEIVABLE_DUE' },
    });
    await resolve(MessageDeliveryService).deliver(delivery.id);
}

describe('link de pagamento no lembrete', () => {
    it('o e-mail do lembrete traz o link da cobrança e mantém o descadastro', async () => {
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
        const title = await createTitle();
        const charge = await db().titleCharge.findUniqueOrThrow({ where: { titleId: title.id } });
        await sendReminder(title.id);
        const sent = mail.send.mock.calls.find(call => call[0].to === 'cliente@example.test')![0];
        expect(sent.text).toContain(`https://app.kontal.test/pagar/${charge.publicToken}`);
        expect(sent.text).toContain('https://app.kontal.test/descadastro?token=');
        expect(sent.variables.url_acao).toBe(`https://app.kontal.test/pagar/${charge.publicToken}`);
        expect(sent.variables.texto_botao).toBe('Ver pagamento');
        expect(sent.headers['List-Unsubscribe-Post']).toBeDefined();
    });

    it('sem cobrança o e-mail segue só com o descadastro', async () => {
        const title = await createTitle();
        await sendReminder(title.id);
        const sent = mail.send.mock.calls.find(call => call[0].to === 'cliente@example.test')![0];
        expect(sent.text).not.toContain('/pagar/');
        expect(sent.variables.url_acao).toContain('/descadastro');
        expect(sent.variables.texto_botao).toBe('Gerenciar avisos');
    });
});
