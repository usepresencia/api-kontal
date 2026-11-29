import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import type { Env } from '@/config/env.schema.js';
import { EMAIL_TRANSPORT, type IEmailTransport } from '@/domain/email/email-transport.interface.js';
import {
    NOTIFICATION_PREFERENCES,
    type INotificationPreferences,
} from '@/domain/notifications/notification-preference.interface.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    InvitationChannel,
    InvitationRecord,
} from '@/domain/invitations/invitation.repository.interface.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { appUrl } from '@/domain/web/app-url.js';
@Injectable()
export class InvitationDeliveryService {
    constructor(
        @Inject(EMAIL_TRANSPORT) private readonly mail: IEmailTransport,
        @Inject(NOTIFICATION_PREFERENCES) private readonly preferences: INotificationPreferences,
        private readonly whatsapp: WhatsAppSenderService,
        private readonly config: ConfigService<Env, true>,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
    ) {}
    /** Link do convite no app, com o token decifrado. */
    private invitationLink(invite: InvitationRecord): string {
        if (!invite.claimTokenCiphertext) throw new Error('Convite sem token de link.');
        const token = this.cipher.decrypt(invite.claimTokenCiphertext, `invitation:${invite.id}`);
        return appUrl(this.config.get('KONTAL_WEB_URL', { infer: true })!, `/convites/${token}`);
    }
    /** Valida cada canal escolhido antes de criar ou reenviar o convite. */
    async prepare(
        companyId: string,
        email: string,
        channels: InvitationChannel[],
        phone?: string | null,
    ) {
        if (!this.config.get('KONTAL_WEB_URL', { infer: true }))
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'O endereço do Kontal ainda não está configurado.',
            );
        for (const channel of channels) await this.assertReady(companyId, email, channel, phone);
    }
    private async assertReady(
        companyId: string,
        email: string,
        channel: InvitationChannel,
        phone?: string | null,
    ) {
        if (channel === 'EMAIL') {
            this.mail.assertReady();
            await this.preferences.recipient(email, 'INVITATION_RECEIVED', 'EMAIL');
            return;
        }
        if (!normalizeWhatsAppPhone(phone))
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'Informe um WhatsApp válido para enviar o convite.',
            );
        await this.whatsapp.assertCanSend(companyId, 'invitation', phone);
    }
    /** Envia o convite pelo canal informado. */
    async send(invite: InvitationRecord, channel: InvitationChannel) {
        await this.assertReady(invite.companyId, invite.email, channel, invite.phone);
        const actionUrl = this.invitationLink(invite);
        const text = `Olá, ${invite.name ?? 'você'}!\n\nVocê foi convidado para acessar ${invite.company.name} no Kontal. Entre com o e-mail ${invite.email} e aceite em ${actionUrl}.\n\nO convite é válido por sete dias. Se não reconhece esta empresa, ignore a mensagem.`;
        if (channel === 'WHATSAPP')
            return this.whatsapp.send(invite.companyId, invite.phone!, 'invitation', text, {
                RECIPIENT_NAME: invite.name ?? 'você',
                COMPANY_NAME: invite.company.name,
                RECIPIENT_EMAIL: invite.email,
                ACTION_LINK: actionUrl,
            });
        await this.mail.send({
            to: invite.email,
            subject: `Convite para acessar ${invite.company.name} no Kontal`,
            text,
            category: 'invitation',
            variables: {
                name: invite.name ?? '',
                company_name: invite.company.name,
                action_url: actionUrl,
                expires_in: '7 dias',
            },
        });
    }
}
