import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { MailtrapEmailTransport } from '@/infrastructure/notifications/mailtrap-email.transport.js';
const { send, Client } = vi.hoisted(() => ({ send: vi.fn(), Client: vi.fn() }));
vi.mock('mailtrap', () => ({
    MailtrapClient: class {
        constructor(options: unknown) {
            Client(options);
        }
        send(payload: unknown) {
            return send(payload);
        }
    },
}));
const configured = {
    MAILTRAP_API_KEY: 'test-mail-token',
    EMAIL_FROM: 'convites@kontal.test',
    EMAIL_NAME_FROM: 'Kontal',
    KONTAL_WEB_URL: 'https://app.kontal.test',
    MAILTRAP_USE_SANDBOX: false,
};
const make = (values: Record<string, unknown>) =>
    new MailtrapEmailTransport({ get: (key: string) => values[key] } as unknown as ConfigService<
        Env,
        true
    >);
const message = {
    to: 'ana@example.com',
    subject: 'Convite',
    text: 'Aceite em https://app.kontal.test/convites',
    variables: {
        name: 'Ana',
        company_name: 'Empresa',
        action_url: 'https://app.kontal.test/convites',
        expires_in: '7 dias',
    },
};
beforeEach(() => {
    vi.clearAllMocks();
    send.mockResolvedValue({ success: true });
});
describe('MailtrapEmailTransport', () => {
    it('usa SDK com remetente e texto transacional', async () => {
        await make(configured).send(message);
        expect(Client).toHaveBeenCalledWith(
            expect.objectContaining({ token: configured.MAILTRAP_API_KEY, sandbox: false }),
        );
        expect(send).toHaveBeenCalledWith({
            from: { email: configured.EMAIL_FROM, name: 'Kontal' },
            to: [{ email: message.to }],
            subject: message.subject,
            text: message.text,
        });
    });
    it('usa template, variáveis e reply-to quando configurados', async () => {
        await make({
            ...configured,
            MAILTRAP_INVITATION_TEMPLATE_UUID: 'template',
            EMAIL_REPLY_TO: 'suporte@kontal.test',
        }).send(message);
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                template_uuid: 'template',
                template_variables: message.variables,
                reply_to: { email: 'suporte@kontal.test' },
            }),
        );
        expect(send.mock.calls[0][0]).not.toHaveProperty('text');
    });
    it('isola sandbox pelo inbox configurado', async () => {
        await make({ ...configured, MAILTRAP_USE_SANDBOX: true, MAILTRAP_INBOX_ID: 123 }).send(
            message,
        );
        expect(Client).toHaveBeenCalledWith(
            expect.objectContaining({ sandbox: true, testInboxId: 123 }),
        );
    });
    it('usa o template de notificações sem reutilizar o de convites e mantém cabeçalhos', async () => {
        const headers = { 'List-Unsubscribe': '<https://app.kontal.test/descadastro>' };
        const variables = { titulo_email: 'Atualização', nome: 'Ana' };
        await make({
            ...configured,
            MAILTRAP_INVITATION_TEMPLATE_UUID: 'invitation-template',
            MAILTRAP_NOTIFICATION_TEMPLATE_UUID: 'notification-template',
        }).send({ ...message, category: 'notification', variables, headers });
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                template_uuid: 'notification-template',
                template_variables: variables,
                headers,
            }),
        );
        expect(send.mock.calls[0][0]).not.toHaveProperty('text');
    });
    it('mantém texto simples quando o template de notificações não está configurado', async () => {
        await make({
            ...configured,
            MAILTRAP_INVITATION_TEMPLATE_UUID: 'invitation-template',
        }).send({ ...message, category: 'notification' });
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ subject: message.subject, text: message.text }),
        );
        expect(send.mock.calls[0][0]).not.toHaveProperty('template_uuid');
    });
    it.each(['MAILTRAP_API_KEY', 'EMAIL_FROM', 'EMAIL_NAME_FROM', 'KONTAL_WEB_URL'])(
        'sem %s não tenta envio',
        async key => {
            await expect(
                make({ ...configured, [key]: undefined }).send(message),
            ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED' });
            expect(send).not.toHaveBeenCalled();
        },
    );
    it('sandbox exige inbox', () => {
        expect(() => make({ ...configured, MAILTRAP_USE_SANDBOX: true }).assertReady()).toThrow(
            expect.objectContaining({ code: 'EMAIL_NOT_CONFIGURED' }),
        );
    });
    it('não considera rejeição do provedor como sucesso', async () => {
        send.mockResolvedValue({ success: false });
        await expect(make(configured).send(message)).rejects.toThrow('Mailtrap rejected email');
    });
});
