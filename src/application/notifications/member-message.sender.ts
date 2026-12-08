import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { EMAIL_TRANSPORT, type IEmailTransport } from '@/domain/email/email-transport.interface.js';
import {
    MESSAGE_DELIVERY_REPOSITORY,
    type IMessageDeliveryRepository,
    type MessageDelivery,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import { appUrl } from '@/domain/web/app-url.js';
import { MemberConsentService } from '@/application/consent/member-consent.service.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import {
    CANCELLED,
    reminderStillValid,
    SENT,
    MEMBER_USE_BY_TYPE,
    type DeliveryOutcome,
} from './delivery-rules.js';
import { deliveryFieldValues } from './delivery-fields.js';
import { notificationEmailVariables } from './notification-email-variables.js';

const MEMBER_REFUSED = 'O membro recusou avisos por WhatsApp.';
const PREFERENCES_PATH = '/meu-perfil?secao=notificacoes';
const MOVEMENTS_PATH = '/operacoes/movimentacoes';

type Member = NonNullable<MessageDelivery['user']>;

/** Envia o aviso a um membro da empresa, por e-mail ou WhatsApp. */
@Injectable()
export class MemberMessageSender {
    constructor(
        @Inject(MESSAGE_DELIVERY_REPOSITORY)
        private readonly repository: IMessageDeliveryRepository,
        @Inject(EMAIL_TRANSPORT) private readonly mail: IEmailTransport,
        private readonly whatsapp: WhatsAppSenderService,
        private readonly config: ConfigService<Env, true>,
        private readonly memberConsents: MemberConsentService,
    ) {}

    /** Envia o aviso se o membro o aceita no canal e o lembrete segue válido. */
    async deliver(row: MessageDelivery): Promise<DeliveryOutcome> {
        const user = row.user!;
        if (!(await this.permitted(row, user))) return CANCELLED;
        if (
            row.channel === 'WHATSAPP' &&
            !(await this.memberConsents.canReceive(row.companyId, row.userId!))
        )
            return { status: 'CANCELLED', reason: MEMBER_REFUSED };
        if (row.channel === 'EMAIL') await this.sendEmail(row, user);
        else await this.sendWhatsApp(row, user);
        return SENT;
    }

    /** Indica se o lembrete vale, o membro aceita o canal e ele pertence à empresa ou à plataforma. */
    private async permitted(row: MessageDelivery, user: Member): Promise<boolean> {
        const preference = await this.repository.preference(row.userId!, row.type);
        return (
            reminderStillValid(row) &&
            (row.channel === 'EMAIL' ? preference.email : preference.whatsapp) &&
            (user.memberships.some(m => m.companyId === row.companyId) ||
                ['INTERNAL_ADMIN', 'INTERNAL_BILLING'].includes(user.platformAccess?.role ?? ''))
        );
    }

    /** Caminho do título (baixa pendente) ou da tela de movimentações; senão o caminho informado. */
    private pathFor(row: MessageDelivery, fallback: string): string {
        if (row.type === 'MOVEMENT_PENDING') return MOVEMENTS_PATH;
        return row.type === 'SETTLEMENT_PENDING' && row.titleId
            ? `/operacoes/titulos/${row.titleId}`
            : fallback;
    }

    private async sendEmail(row: MessageDelivery, user: Member): Promise<void> {
        const base = this.requireWebUrl();
        this.mail.assertReady();
        const actionUrl = appUrl(base, this.pathFor(row, '/home'));
        const preferencesUrl = appUrl(base, `${PREFERENCES_PATH}&painel=preferencias`);
        await this.mail.send({
            to: user.email,
            subject: row.title,
            text: `${row.title}\n\n${row.description}\n\nAcessar o Kontal: ${actionUrl}\n\nPreferências de notificação: ${preferencesUrl}`,
            category: 'notification',
            variables: notificationEmailVariables(row, {
                name: user.name.split(' ')[0],
                audience: 'member',
                actionUrl,
                actionText: 'Acessar o Kontal',
                preferencesUrl,
            }),
        });
    }

    private async sendWhatsApp(row: MessageDelivery, user: Member): Promise<void> {
        const base = this.requireWebUrl();
        const use = MEMBER_USE_BY_TYPE[row.type];
        if (user.phone && use && (row.titleRecord || row.type === 'MOVEMENT_PENDING')) {
            const phone = user.phone;
            const name = user.name.split(' ')[0];
            const actionLink = appUrl(
                base,
                row.titleRecord ? `/operacoes/titulos/${row.titleId}` : this.pathFor(row, '/home'),
            );
            await this.whatsapp.sendTemplate(row.companyId, phone, use, null, fields =>
                deliveryFieldValues(row, { name, phone, paymentLink: null, actionLink }, fields),
            );
            return;
        }
        if (!user.phone) throw new Error('Phone missing');
        const link = appUrl(base, this.pathFor(row, PREFERENCES_PATH));
        await this.whatsapp.send(
            row.companyId,
            user.phone,
            'notification',
            `${row.title}\n\n${row.description}\n\n${link}`,
            { REQUEST_TITLE: row.title, REQUEST_DETAIL: row.description, ACTION_LINK: link },
        );
    }

    private requireWebUrl(): string {
        const base = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!base) throw new Error('Configuration missing');
        return base;
    }
}
