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
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import type { TemplateFields } from '@/domain/whatsapp/whatsapp-template.js';

const PARTY_PURPOSE: Record<
    string,
    'reminder_due' | 'reminder_overdue' | 'title_created' | 'title_settled'
> = {
    RECEIVABLE_DUE: 'reminder_due',
    RECEIVABLE_OVERDUE: 'reminder_overdue',
    RECEIVABLE_CREATED: 'title_created',
    RECEIVABLE_RECEIVED: 'title_settled',
};
/** Avisos que levam o link de pagamento quando o título tem cobrança ativa. */
const PAYABLE_BY_LINK = new Set(['RECEIVABLE_DUE', 'RECEIVABLE_OVERDUE', 'RECEIVABLE_CREATED']);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });
const brDate = (date: Date) => {
    const iso = dayOf(date);
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};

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
    ) {}
    /** Campos de um aviso de título: nome, descrição, valor e data. */
    private titleFields(row: MessageDelivery, recipientName: string): TemplateFields {
        const title = row.titleRecord!;
        return {
            RECIPIENT_NAME: recipientName,
            TITLE_DESCRIPTION: title.description,
            TITLE_AMOUNT: `R$ ${money.format(row.amount ?? title.amount)}`,
            TITLE_DUE_DATE: brDate(
                isEventType(row.type) && row.expirationSnapshot
                    ? row.expirationSnapshot
                    : title.expirationDate,
            ),
        };
    }
    /** Envia o lembrete à contraparte: e-mail com link de descadastro ou WhatsApp por template. */
    private paymentLink(row: MessageDelivery): string | null {
        const base = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!row.chargeToken || !base || !PAYABLE_BY_LINK.has(row.type)) return null;
        return new URL(`/pagar/${row.chargeToken}`, base).toString();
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
                variables: {
                    title: row.title,
                    description: row.description,
                    action_url: payment ?? links.page,
                },
                headers: {
                    'List-Unsubscribe': `<${links.oneClick}>`,
                    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                },
            });
            return;
        }
        const fields = this.titleFields(row, party.name);
        const purpose = PARTY_PURPOSE[row.type] ?? 'reminder_due';
        const templateId = row.templateId ?? row.rule?.templateId;
        if (templateId)
            await this.whatsapp.sendTemplateById(
                row.companyId,
                party.phone,
                templateId,
                purpose,
                fields,
            );
        else if (payment && row.chargeToken)
            await this.sendWithLink(row, party.phone, fields, payment, row.chargeToken);
        else await this.whatsapp.sendPurpose(row.companyId, party.phone, purpose, fields);
    }
    /** Usa o template de cobrança; se a conexão ainda não o tem, cai no aviso comum, sem o link. */
    private async sendWithLink(
        row: MessageDelivery,
        phone: string,
        fields: TemplateFields,
        link: string,
        token: string,
    ) {
        try {
            await this.whatsapp.sendPurpose(
                row.companyId,
                phone,
                'charge',
                { ...fields, PAYMENT_LINK: link },
                token,
            );
        } catch (error) {
            if (!(error instanceof DomainError) || error.code !== ErrorCode.WHATSAPP_NOT_CONFIGURED)
                throw error;
            await this.whatsapp.sendPurpose(
                row.companyId,
                phone,
                PARTY_PURPOSE[row.type] ?? 'reminder_due',
                fields,
            );
        }
    }
    async deliver(id: string): Promise<void> {
        const row = await this.repository.claim(id);
        if (!row) return;
        let status: MessageDeliveryStatus = 'CANCELLED';
        let failure: unknown;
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
                if (permitted) {
                    const base = this.config.get('KONTAL_WEB_URL', { infer: true });
                    if (!base) throw new Error('Configuration missing');
                    const path =
                        row.type === 'SETTLEMENT_PENDING' && row.titleId
                            ? `/operacoes/titulos/${row.titleId}`
                            : '/meu-perfil?secao=notificacoes';
                    const link = new URL(path, base).toString();
                    const text = `${row.title}\n\n${row.description}\n\n${link}`;
                    if (row.channel === 'EMAIL') {
                        this.mail.assertReady();
                        await this.mail.send({
                            to: row.user.email,
                            subject: row.title,
                            text,
                            category: 'notification',
                            variables: {
                                title: row.title,
                                description: row.description,
                                action_url: link,
                            },
                        });
                    } else if (row.user.phone && row.titleRecord && ownerTemplateId(row)) {
                        await this.whatsapp.sendTemplateById(
                            row.companyId,
                            row.user.phone,
                            ownerTemplateId(row)!,
                            PARTY_PURPOSE[row.type] ?? 'reminder_due',
                            this.titleFields(row, row.user.name.split(' ')[0]),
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
            failure = error;
            status = row.attempts >= 3 ? 'FAILED' : 'RETRYING';
        }
        await this.repository.finish(row, status);
        // Propaga só o erro seguro para o Redis.
        if (failure) throw new Error('Falha temporária no envio da mensagem.');
    }
}
