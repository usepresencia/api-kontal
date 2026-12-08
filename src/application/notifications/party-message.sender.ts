import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { canReceive } from '@/domain/consent/party-consent.js';
import { EMAIL_TRANSPORT, type IEmailTransport } from '@/domain/email/email-transport.interface.js';
import {
    MESSAGE_DELIVERY_REPOSITORY,
    type IMessageDeliveryRepository,
    type MessageDelivery,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import { appUrl } from '@/domain/web/app-url.js';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import {
    CANCELLED,
    ownerTemplateId,
    reminderStillValid,
    SENT,
    USE_BY_TYPE,
    type DeliveryOutcome,
} from './delivery-rules.js';
import { deliveryFieldValues } from './delivery-fields.js';
import { notificationEmailVariables } from './notification-email-variables.js';

/** Avisos que levam o link de pagamento quando o título tem cobrança ativa. */
const PAYABLE_BY_LINK = new Set(['RECEIVABLE_DUE', 'RECEIVABLE_OVERDUE', 'RECEIVABLE_CREATED']);
/** Lembretes que só existem com cobrança ativa: sem ela, não há o que pagar pelo link. */
const NEEDS_CHARGE = new Set(['RECEIVABLE_DUE', 'RECEIVABLE_OVERDUE']);
const NO_CHARGE: DeliveryOutcome = {
    status: 'CANCELLED',
    reason: 'O título não tem mais cobrança em aberto.',
};

/** Envia o aviso à contraparte: e-mail com link de descadastro ou WhatsApp por template. */
@Injectable()
export class PartyMessageSender {
    constructor(
        @Inject(MESSAGE_DELIVERY_REPOSITORY)
        private readonly repository: IMessageDeliveryRepository,
        @Inject(EMAIL_TRANSPORT) private readonly mail: IEmailTransport,
        private readonly whatsapp: WhatsAppSenderService,
        private readonly config: ConfigService<Env, true>,
        private readonly partyConsent: PartyConsentService,
    ) {}

    /** Envia o aviso se o lembrete segue válido e a contraparte aceita o canal. */
    async deliver(row: MessageDelivery): Promise<DeliveryOutcome> {
        const consent = await this.repository.consent(row.partyId!, row.channel);
        if (!reminderStillValid(row) || !canReceive(row.channel, consent)) return CANCELLED;
        const payment = this.paymentLink(row);
        if (!payment && NEEDS_CHARGE.has(row.type)) return NO_CHARGE;
        if (row.channel === 'EMAIL') await this.sendEmail(row, payment);
        else await this.sendWhatsApp(row, payment);
        return SENT;
    }

    /** Link público de pagamento do aviso, ou `null` quando o aviso não leva cobrança. */
    private paymentLink(row: MessageDelivery): string | null {
        const base = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!row.chargeToken || !base || !PAYABLE_BY_LINK.has(row.type)) return null;
        return appUrl(base, `/pagar/${row.chargeToken}`);
    }

    private async sendEmail(row: MessageDelivery, payment: string | null): Promise<void> {
        const party = row.party!;
        const links = this.partyConsent.unsubscribeLinks(row.partyId!, row.companyId);
        this.mail.assertReady();
        await this.mail.send({
            to: party.email,
            subject: row.title,
            text: `${row.title}\n\n${row.description}\n\n${payment ? `Para pagar: ${payment}\n\n` : ''}Para deixar de receber estes avisos: ${links.page}`,
            category: 'notification',
            variables: notificationEmailVariables(row, {
                name: party.name,
                audience: 'client',
                actionUrl: payment ?? links.page,
                actionText: payment ? 'Ver pagamento' : 'Gerenciar avisos',
                preferencesUrl: links.page,
            }),
            headers: {
                'List-Unsubscribe': `<${links.oneClick}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
        });
    }

    private async sendWhatsApp(row: MessageDelivery, payment: string | null): Promise<void> {
        const party = row.party!;
        await this.whatsapp.sendTemplate(
            row.companyId,
            party.phone,
            USE_BY_TYPE[row.type] ?? 'reminder_due',
            ownerTemplateId(row),
            fields =>
                deliveryFieldValues(
                    row,
                    { name: party.name, phone: party.phone, paymentLink: payment },
                    fields,
                ),
        );
    }
}
