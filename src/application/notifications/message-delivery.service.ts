import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { EMAIL_TRANSPORT, type IEmailTransport } from '@/domain/email/email-transport.interface.js';
import {
    INVITATION_UNIT_OF_WORK,
    type IInvitationUnitOfWork,
} from '@/domain/invitations/invitation-unit-of-work.interface.js';
import {
    MESSAGE_DELIVERY_REPOSITORY,
    type IMessageDeliveryRepository,
    type MessageDelivery,
    type MessageDeliveryStatus,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { canReceive } from '@/domain/consent/party-consent.js';
import { isEventType } from '@/domain/reminders/event-rule.js';
import { ConsentRequestService } from '@/application/consent/consent-request.service.js';
import { MemberConsentService } from '@/application/consent/member-consent.service.js';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { TemplateFillError, type TemplateUse } from '@/domain/whatsapp/whatsapp-template.js';
import type { NotificationType } from '@/domain/notifications/notification.repository.interface.js';
import { deliveryFieldValues } from './delivery-fields.js';
import { appUrl } from '@/domain/web/app-url.js';
import { notificationEmailVariables } from './notification-email-variables.js';
import { EmailAccessService } from '@/application/auth/email-access.service.js';

/** Uso do template para cada tipo de aviso de título. */
const USE_BY_TYPE: Partial<Record<NotificationType, TemplateUse>> = {
    PAYABLE_DUE: 'reminder_due',
    RECEIVABLE_DUE: 'reminder_due',
    PAYABLE_OVERDUE: 'reminder_overdue',
    RECEIVABLE_OVERDUE: 'reminder_overdue',
    PAYABLE_CREATED: 'title_created',
    RECEIVABLE_CREATED: 'title_created',
    PAYABLE_PAID: 'title_settled',
    RECEIVABLE_RECEIVED: 'title_settled',
};
const EXHAUSTED = 'Não foi possível enviar depois de três tentativas.';
const MEMBER_REFUSED = 'O membro recusou avisos por WhatsApp.';
/** Avisos que levam o link de pagamento quando o título tem cobrança ativa. */
const PAYABLE_BY_LINK = new Set(['RECEIVABLE_DUE', 'RECEIVABLE_OVERDUE', 'RECEIVABLE_CREATED']);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Um lembrete só vale se o título segue em aberto, com o mesmo vencimento, e a regra segue ativa. */
function reminderStillValid(row: MessageDelivery): boolean {
    if (!row.titleId) return true;
    // Aviso de movimentação (título criado ou baixa): vale enquanto o título existir, em qualquer status.
    if (isEventType(row.type) || row.type === 'SETTLEMENT_PENDING') return row.titleRecord !== null;
    return (
        row.titleRecord?.status === 'OPEN' &&
        !!row.expirationSnapshot &&
        dayOf(row.titleRecord.expirationDate) === dayOf(row.expirationSnapshot) &&
        row.rule?.isActive === true
    );
}

const ownerTemplateId = (row: MessageDelivery) => row.templateId ?? row.rule?.templateId ?? null;

@Injectable()
export class MessageDeliveryService {
    constructor(
        @Inject(MESSAGE_DELIVERY_REPOSITORY)
        private readonly repository: IMessageDeliveryRepository,
        @Inject(EMAIL_TRANSPORT) private readonly mail: IEmailTransport,
        private readonly whatsapp: WhatsAppSenderService,
        private readonly invitations: InvitationDeliveryService,
        @Inject(INVITATION_UNIT_OF_WORK) private readonly work: IInvitationUnitOfWork,
        private readonly config: ConfigService<Env, true>,
        private readonly partyConsent: PartyConsentService,
        private readonly consentRequests: ConsentRequestService,
        private readonly memberConsents: MemberConsentService,
        private readonly emailAccess: EmailAccessService,
    ) {}
    /** Envia o lembrete à contraparte: e-mail com link de descadastro ou WhatsApp por template. */
    private paymentLink(row: MessageDelivery): string | null {
        const base = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!row.chargeToken || !base || !PAYABLE_BY_LINK.has(row.type)) return null;
        return appUrl(base, `/pagar/${row.chargeToken}`);
    }
    private async sendToParty(row: MessageDelivery) {
        const party = row.party!;
        const payment = this.paymentLink(row);
        if (row.channel === 'EMAIL') {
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
            return;
        }
        await this.whatsapp.sendTemplate(
            row.companyId,
            party.phone,
            USE_BY_TYPE[row.type] ?? 'reminder_due',
            row.templateId ?? row.rule?.templateId ?? null,
            fields =>
                deliveryFieldValues(
                    row,
                    { name: party.name, phone: party.phone, paymentLink: payment },
                    fields,
                ),
        );
    }
    async deliver(id: string): Promise<void> {
        const row = await this.repository.claim(id);
        if (!row) return;
        let status: MessageDeliveryStatus = 'CANCELLED';
        let failure: unknown;
        let reason: string | null = null;
        try {
            if (row.company.isActive && row.invitation) {
                const invite = row.invitation;
                const valid =
                    invite.status === 'PENDING' &&
                    invite.expiresAt > new Date() &&
                    invite.lastSentAt.getTime() === row.invitationSentAt?.getTime() &&
                    (invite.invitedBy.platformAccess?.role === 'INTERNAL_ADMIN' ||
                        invite.invitedBy.memberships.some(m => m.companyId === row.companyId));
                if (valid) {
                    if (row.attempts > 1)
                        await this.work.transaction(async tx => {
                            const now = new Date();
                            const counts = await tx.sendCounts(
                                row.companyId,
                                invite.invitedById,
                                new Date(now.getTime() - 600_000),
                            );
                            if (counts.company >= 20 || counts.actor >= 20)
                                throw new DomainError(
                                    ErrorCode.INVITATION_COOLDOWN,
                                    'Limite de tentativas atingido.',
                                );
                            await tx.recordSend(invite.id, row.companyId, invite.invitedById, now, {
                                queueDelivery: false,
                            });
                        });
                    await this.invitations.send(invite, row.channel);
                    status = 'SENT';
                }
            } else if (row.company.isActive && row.type === 'CONSENT_REQUEST' && row.partyId) {
                const result = await this.consentRequests.deliver(row.companyId, row.partyId);
                status = result === 'SENT' ? 'SENT' : 'CANCELLED';
            } else if (row.company.isActive && row.type === 'CONSENT_REQUEST' && row.userId) {
                const result = await this.memberConsents.deliver(row.companyId, row.userId);
                status = result === 'SENT' ? 'SENT' : 'CANCELLED';
            } else if (row.company.isActive && row.party && row.partyId) {
                const consent = await this.repository.consent(row.partyId, row.channel);
                if (reminderStillValid(row) && canReceive(row.channel, consent)) {
                    await this.sendToParty(row);
                    status = 'SENT';
                }
            } else if (row.company.isActive && row.user) {
                const preference = await this.repository.preference(row.userId!, row.type);
                const permitted =
                    reminderStillValid(row) &&
                    (row.channel === 'EMAIL' ? preference.email : preference.whatsapp) &&
                    (row.user.memberships.some(m => m.companyId === row.companyId) ||
                        ['INTERNAL_ADMIN', 'INTERNAL_BILLING'].includes(
                            row.user.platformAccess?.role ?? '',
                        ));
                if (
                    permitted &&
                    row.channel === 'WHATSAPP' &&
                    !(await this.memberConsents.canReceive(row.companyId, row.userId!))
                ) {
                    reason = MEMBER_REFUSED;
                } else if (permitted) {
                    const base = this.config.get('KONTAL_WEB_URL', { infer: true });
                    if (!base) throw new Error('Configuration missing');
                    const path =
                        row.type === 'SETTLEMENT_PENDING' && row.titleId
                            ? `/operacoes/titulos/${row.titleId}`
                            : '/meu-perfil?secao=notificacoes';
                    const link = appUrl(base, path);
                    const text = `${row.title}\n\n${row.description}\n\n${link}`;
                    if (row.channel === 'EMAIL') {
                        this.mail.assertReady();
                        const accessPath =
                            row.type === 'SETTLEMENT_PENDING' && row.titleId
                                ? `/operacoes/titulos/${row.titleId}`
                                : '/home';
                        const actionUrl = await this.emailAccess.link(
                            row.userId!,
                            row.user.email,
                            row.companyId,
                            accessPath,
                        );
                        const preferencesUrl = await this.emailAccess.link(
                            row.userId!,
                            row.user.email,
                            row.companyId,
                            '/meu-perfil?secao=notificacoes&painel=preferencias',
                        );
                        await this.mail.send({
                            to: row.user.email,
                            subject: row.title,
                            text: `${row.title}\n\n${row.description}\n\nAcessar o Kontal: ${actionUrl}\n\nPreferências de notificação: ${preferencesUrl}`,
                            category: 'notification',
                            variables: notificationEmailVariables(row, {
                                name: row.user.name.split(' ')[0],
                                audience: 'member',
                                actionUrl,
                                actionText: 'Acessar o Kontal',
                                preferencesUrl,
                            }),
                        });
                    } else if (row.user.phone && row.titleRecord && ownerTemplateId(row)) {
                        const phone = row.user.phone;
                        const name = row.user.name.split(' ')[0];
                        await this.whatsapp.sendTemplate(
                            row.companyId,
                            phone,
                            USE_BY_TYPE[row.type] ?? 'reminder_due',
                            ownerTemplateId(row),
                            fields =>
                                deliveryFieldValues(
                                    row,
                                    { name, phone, paymentLink: null },
                                    fields,
                                ),
                        );
                    } else {
                        if (!row.user.phone) throw new Error('Phone missing');
                        await this.whatsapp.send(
                            row.companyId,
                            row.user.phone,
                            'notification',
                            text,
                            {
                                REQUEST_TITLE: row.title,
                                REQUEST_DETAIL: row.description,
                                ACTION_LINK: link,
                            },
                        );
                    }
                    status = 'SENT';
                }
            }
        } catch (error) {
            if (error instanceof TemplateFillError) {
                status = 'FAILED';
                reason = error.message;
            } else {
                failure = error;
                status = row.attempts >= 3 ? 'FAILED' : 'RETRYING';
                if (status === 'FAILED') reason = EXHAUSTED;
            }
        }
        if (reason) await this.repository.finish(row, status, reason);
        else await this.repository.finish(row, status);
        // Propaga só o erro seguro para o Redis.
        if (failure) throw new Error('Falha temporária no envio da mensagem.');
    }
}
