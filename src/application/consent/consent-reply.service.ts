import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    PARTY_CONSENT_REPOSITORY,
    type IPartyConsentRepository,
} from '@/domain/consent/party-consent.repository.interface.js';
import {
    CONSENT_BUTTON_IDS,
    parseConsentReply,
    type ConsentReply,
} from '@/domain/consent/parse-consent-reply.js';
import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import { DEFAULT_AUTO_REPLIES, type AutoReplyKind } from '@/domain/whatsapp/default-templates.js';
import {
    WHATSAPP_AUTO_REPLY_REPOSITORY,
    type IWhatsAppAutoReplyRepository,
} from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import {
    normalizeWhatsAppPhone,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { MemberConsentService } from './member-consent.service.js';
import { PartyConsentService } from './party-consent.service.js';

const OUTCOME: Record<ConsentReply, { status: ConsentStatus; reply: AutoReplyKind; next: string }> =
    {
        ACCEPT: { status: 'ACCEPTED', reply: 'ACCEPTED', next: CONSENT_BUTTON_IDS.revoke },
        RESUME: { status: 'ACCEPTED', reply: 'ACCEPTED', next: CONSENT_BUTTON_IDS.revoke },
        REFUSE: { status: 'REFUSED', reply: 'REFUSED', next: CONSENT_BUTTON_IDS.resume },
        REVOKE: { status: 'REFUSED', reply: 'REFUSED', next: CONSENT_BUTTON_IDS.resume },
    };

/** Aplica o clique de um botão de consentimento e responde com o botão oposto. */
@Injectable()
export class ConsentReplyService {
    private readonly logger = new Logger(ConsentReplyService.name);

    constructor(
        @Inject(PARTY_CONSENT_REPOSITORY) private readonly repository: IPartyConsentRepository,
        private readonly consent: PartyConsentService,
        private readonly sender: WhatsAppSenderService,
        @Inject(WHATSAPP_AUTO_REPLY_REPOSITORY)
        private readonly replies: IWhatsAppAutoReplyRepository,
        private readonly members: MemberConsentService,
    ) {}

    /**
     * Clientes e membros são achados pelo telefone de quem enviou e pela conexão da empresa,
     * nunca pelo conteúdo do botão. Texto livre (id ausente ou desconhecido) é ignorado.
     */
    async handle(
        connection: WhatsAppConnection,
        fromPhone: string,
        buttonId: string | undefined,
    ): Promise<void> {
        const reply = parseConsentReply(buttonId);
        const phone = normalizeWhatsAppPhone(fromPhone);
        if (!reply || !phone) return;
        const parties = await this.repository.partiesByPhone(connection.companyId, phone);
        const members = await this.members.membersByPhone(connection.companyId, phone);
        const recipient = parties[0] ?? members[0];
        if (!recipient) return;
        const outcome = OUTCOME[reply];
        for (const { id } of parties)
            await this.consent.setStatus({
                partyId: id,
                channel: 'WHATSAPP',
                status: outcome.status,
                source: 'BUTTON',
            });
        for (const { userId } of members)
            await this.members.setStatus(connection.companyId, userId, outcome.status, 'BUTTON');
        const saved = await this.replies.find(connection.companyId, outcome.reply);
        const template = saved ?? DEFAULT_AUTO_REPLIES[outcome.reply];
        const text = template.text
            .replaceAll('{{nome}}', recipient.name)
            .replaceAll('{{empresa}}', recipient.companyName);
        try {
            await this.sender.replyWithButton(connection.companyId, phone, text, {
                id: outcome.next,
                title: template.button,
            });
        } catch {
            this.logger.warn('Não foi possível responder ao clique de consentimento.');
        }
    }
}
