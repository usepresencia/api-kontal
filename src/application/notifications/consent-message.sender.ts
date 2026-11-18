import { Injectable } from '@nestjs/common';
import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import { ConsentRequestService } from '@/application/consent/consent-request.service.js';
import { MemberConsentService } from '@/application/consent/member-consent.service.js';
import { CANCELLED, SENT, type DeliveryOutcome } from './delivery-rules.js';

/** Envia o pedido de consentimento de uma entrega, à contraparte ou ao membro. */
@Injectable()
export class ConsentMessageSender {
    constructor(
        private readonly consentRequests: ConsentRequestService,
        private readonly memberConsents: MemberConsentService,
    ) {}

    /** Envia o pedido à contraparte da entrega ou, sem ela, ao usuário dela. */
    async deliver(row: MessageDelivery): Promise<DeliveryOutcome> {
        const result = row.partyId
            ? await this.consentRequests.deliver(row.companyId, row.partyId)
            : await this.memberConsents.deliver(row.companyId, row.userId!);
        return result === 'SENT' ? SENT : CANCELLED;
    }
}
