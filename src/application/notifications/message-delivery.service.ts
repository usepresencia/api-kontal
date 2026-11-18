import { Inject, Injectable } from '@nestjs/common';
import {
    MESSAGE_DELIVERY_REPOSITORY,
    type IMessageDeliveryRepository,
    type MessageDelivery,
    type MessageDeliveryStatus,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import { TemplateFillError } from '@/domain/whatsapp/whatsapp-template.js';
import { ConsentMessageSender } from './consent-message.sender.js';
import { CANCELLED, type DeliveryOutcome } from './delivery-rules.js';
import { InvitationMessageSender } from './invitation-message.sender.js';
import { MemberMessageSender } from './member-message.sender.js';
import { PartyMessageSender } from './party-message.sender.js';

const MAX_ATTEMPTS = 3;
const EXHAUSTED = 'Não foi possível enviar depois de três tentativas.';

/** Entrega as mensagens da fila escolhendo o remetente de cada uma e registrando o resultado. */
@Injectable()
export class MessageDeliveryService {
    constructor(
        @Inject(MESSAGE_DELIVERY_REPOSITORY)
        private readonly repository: IMessageDeliveryRepository,
        private readonly invitations: InvitationMessageSender,
        private readonly consents: ConsentMessageSender,
        private readonly parties: PartyMessageSender,
        private readonly members: MemberMessageSender,
    ) {}

    /** Entrega a mensagem e grava o estado final; relança só uma falha temporária para a fila repetir. */
    async deliver(id: string): Promise<void> {
        const row = await this.repository.claim(id);
        if (!row) return;
        let status: MessageDeliveryStatus;
        let reason: string | undefined;
        let failed = false;
        try {
            ({ status, reason } = await this.send(row));
        } catch (error) {
            if (error instanceof TemplateFillError) {
                status = 'FAILED';
                reason = error.message;
            } else {
                failed = true;
                status = row.attempts >= MAX_ATTEMPTS ? 'FAILED' : 'RETRYING';
                if (status === 'FAILED') reason = EXHAUSTED;
            }
        }
        if (reason) await this.repository.finish(row, status, reason);
        else await this.repository.finish(row, status);
        if (failed) throw new Error('Falha temporária no envio da mensagem.');
    }

    /** Escolhe o remetente pelo destinatário da entrega. */
    private send(row: MessageDelivery): Promise<DeliveryOutcome> {
        if (!row.company.isActive) return Promise.resolve(CANCELLED);
        if (row.invitation) return this.invitations.deliver(row);
        if (row.type === 'CONSENT_REQUEST' && (row.partyId || row.userId))
            return this.consents.deliver(row);
        if (row.party && row.partyId) return this.parties.deliver(row);
        if (row.user) return this.members.deliver(row);
        return Promise.resolve(CANCELLED);
    }
}
