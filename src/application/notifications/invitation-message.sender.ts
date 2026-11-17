import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    INVITATION_UNIT_OF_WORK,
    type IInvitationUnitOfWork,
} from '@/domain/invitations/invitation-unit-of-work.interface.js';
import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import { CANCELLED, SENT, type DeliveryOutcome } from './delivery-rules.js';

const WINDOW_MS = 600_000;
const SEND_LIMIT = 20;

/** Envia o convite de uma entrega enquanto ele segue pendente, vigente e do mesmo envio. */
@Injectable()
export class InvitationMessageSender {
    constructor(
        @Inject(INVITATION_UNIT_OF_WORK) private readonly work: IInvitationUnitOfWork,
        private readonly invitations: InvitationDeliveryService,
    ) {}

    /** Envia o convite da entrega, ou cancela quando ele deixou de valer. */
    async deliver(row: MessageDelivery): Promise<DeliveryOutcome> {
        const invite = row.invitation!;
        const valid =
            invite.status === 'PENDING' &&
            invite.expiresAt > new Date() &&
            invite.lastSentAt.getTime() === row.invitationSentAt?.getTime() &&
            (invite.invitedBy.platformAccess?.role === 'INTERNAL_ADMIN' ||
                invite.invitedBy.memberships.some(m => m.companyId === row.companyId));
        if (!valid) return CANCELLED;
        if (row.attempts > 1) await this.recordRetry(row, invite);
        await this.invitations.send(invite, row.channel);
        return SENT;
    }

    /** Registra a nova tentativa, recusando-a acima do limite de envios na janela. */
    private async recordRetry(
        row: MessageDelivery,
        invite: NonNullable<MessageDelivery['invitation']>,
    ): Promise<void> {
        await this.work.transaction(async tx => {
            const now = new Date();
            const counts = await tx.sendCounts(
                row.companyId,
                invite.invitedById,
                new Date(now.getTime() - WINDOW_MS),
            );
            if (counts.company >= SEND_LIMIT || counts.actor >= SEND_LIMIT)
                throw new DomainError(
                    ErrorCode.INVITATION_COOLDOWN,
                    'Limite de tentativas atingido.',
                );
            await tx.recordSend(invite.id, row.companyId, invite.invitedById, now, {
                queueDelivery: false,
            });
        });
    }
}
