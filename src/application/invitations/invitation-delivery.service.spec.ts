import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { InvitationDeliveryService } from './invitation-delivery.service.js';
import type { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import type { IEmailTransport } from '@/domain/email/email-transport.interface.js';
import type { INotificationPreferences } from '@/domain/notifications/notification-preference.interface.js';
import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';

const mail = { assertReady: vi.fn(), send: vi.fn() };
const preferences = { recipient: vi.fn() };
const whatsapp = { assertCanSend: vi.fn(), send: vi.fn() };
const service = new InvitationDeliveryService(
    mail as unknown as IEmailTransport,
    preferences as unknown as INotificationPreferences,
    whatsapp as unknown as WhatsAppSenderService,
    { get: () => 'https://app.kontal.test' } as unknown as ConfigService<Env, true>,
    { decrypt: (value: string) => value.replace('cifrado:', '') } as never,
);
const invite = {
    id: 'i1',
    companyId: 'c1',
    email: 'ana@example.com',
    name: 'Ana',
    company: { name: 'Empresa' },
    claimTokenCiphertext: 'cifrado:tok-123',
} as InvitationRecord;

beforeEach(() => {
    vi.resetAllMocks();
    preferences.recipient.mockResolvedValue({ id: 'u1' });
});

describe('prepare', () => {
    it('valida cada canal escolhido, com o WhatsApp informado no convite', async () => {
        await service.prepare('c1', 'ana@example.com', ['EMAIL', 'WHATSAPP'], '5511900000000');
        expect(mail.assertReady).toHaveBeenCalledOnce();
        expect(preferences.recipient).toHaveBeenCalledWith(
            'ana@example.com',
            'INVITATION_RECEIVED',
            'EMAIL',
        );
        expect(whatsapp.assertCanSend).toHaveBeenCalledWith('c1', 'invitation', '5511900000000');
    });
    it('não consulta conta nem preferências para enviar pelo WhatsApp', async () => {
        await service.prepare('c1', 'novo@example.com', ['WHATSAPP'], '5511900000000');
        expect(preferences.recipient).not.toHaveBeenCalled();
    });
    it('recusa todos os canais se um deles não pode enviar', async () => {
        whatsapp.assertCanSend.mockRejectedValue(new Error('sem template'));
        await expect(
            service.prepare('c1', 'ana@example.com', ['EMAIL', 'WHATSAPP'], '5511900000000'),
        ).rejects.toThrow('sem template');
    });
    it('exige um WhatsApp válido no convite', async () => {
        await expect(
            service.prepare('c1', 'ana@example.com', ['WHATSAPP'], '123'),
        ).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
        await expect(
            service.prepare('c1', 'ana@example.com', ['WHATSAPP'], null),
        ).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
        expect(whatsapp.assertCanSend).not.toHaveBeenCalled();
    });
});

describe('send', () => {
    it('envia somente pelo canal da entrega', async () => {
        await service.send(invite, 'EMAIL');
        expect(mail.send).toHaveBeenCalledOnce();
        expect(whatsapp.send).not.toHaveBeenCalled();
    });
    it('envia pelo WhatsApp informado no convite, com os parâmetros do template', async () => {
        await service.send({ ...invite, phone: '5511900000000' }, 'WHATSAPP');
        expect(whatsapp.send).toHaveBeenCalledWith(
            'c1',
            '5511900000000',
            'invitation',
            expect.stringContaining('Empresa'),
            {
                RECIPIENT_NAME: 'Ana',
                COMPANY_NAME: 'Empresa',
                RECIPIENT_EMAIL: 'ana@example.com',
                ACTION_LINK: 'https://app.kontal.test/convites/tok-123',
            },
        );
        expect(mail.send).not.toHaveBeenCalled();
    });
    it('o e-mail leva o mesmo link do convite', async () => {
        mail.assertReady.mockReturnValue(undefined);
        await service.send(invite, 'EMAIL');
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                text: expect.stringContaining('https://app.kontal.test/convites/tok-123'),
                variables: expect.objectContaining({
                    action_url: 'https://app.kontal.test/convites/tok-123',
                }),
            }),
        );
    });
    it('não envia pelo WhatsApp um convite sem o número', async () => {
        await expect(service.send(invite, 'WHATSAPP')).rejects.toMatchObject({
            code: 'WHATSAPP_UNAVAILABLE',
        });
        expect(whatsapp.send).not.toHaveBeenCalled();
    });
});

it('com o app num caminho, o link do convite mantém o caminho', async () => {
    const withPath = new InvitationDeliveryService(
        mail as unknown as IEmailTransport,
        preferences as unknown as INotificationPreferences,
        whatsapp as unknown as WhatsAppSenderService,
        { get: () => 'https://x.test/kontal/' } as unknown as ConfigService<Env, true>,
        { decrypt: (value: string) => value.replace('cifrado:', '') } as never,
    );
    await withPath.send({ ...invite, phone: '5511900000000' }, 'WHATSAPP');
    expect(whatsapp.send).toHaveBeenCalledWith(
        'c1',
        '5511900000000',
        'invitation',
        expect.any(String),
        expect.objectContaining({ ACTION_LINK: 'https://x.test/kontal/convites/tok-123' }),
    );
});
