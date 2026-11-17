import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';
import type { NotificationPreference } from './notification-preference.interface.js';
import type { NotificationType } from './notification.repository.interface.js';
export type MessageDeliveryStatus = 'SENT' | 'CANCELLED' | 'FAILED' | 'RETRYING';
interface DeliveryIdentity {
    platformAccess: { role: string } | null;
    memberships: { companyId: string }[];
}
export interface MessageDelivery {
    id: string;
    userId: string | null;
    companyId: string;
    type: NotificationType;
    channel: 'EMAIL' | 'WHATSAPP';
    title: string;
    description: string;
    attempts: number;
    invitationId: string | null;
    invitationSentAt: Date | null;
    titleId: string | null;
    expirationSnapshot: Date | null;
    partyId: string | null;
    templateId: string | null;
    amount: number | null;
    /** Token público da cobrança ativa do título no Asaas, se houver. */
    chargeToken: string | null;
    party: { name: string; email: string; phone: string } | null;
    titleRecord: {
        status: string;
        expirationDate: Date;
        description: string;
        amount: number;
        /** Cliente ou fornecedor do título, para dar contexto ao aviso. */
        partyName: string | null;
        /** Razão social do cliente ou fornecedor, quando o nome do cadastro é um apelido. */
        partySocialReason: string | null;
    } | null;
    rule: { isActive: boolean; templateId: string | null } | null;
    company: { isActive: boolean; name: string };
    user: (DeliveryIdentity & { name: string; email: string; phone: string | null }) | null;
    invitation: (InvitationRecord & { invitedBy: DeliveryIdentity }) | null;
}
export interface IMessageDeliveryRepository {
    claim(id: string): Promise<MessageDelivery | null>;
    /** Estado atual do consentimento da contraparte no canal; `null` se nunca houve registro. */
    consent(partyId: string, channel: 'EMAIL' | 'WHATSAPP'): Promise<ConsentStatus | null>;
    preference(userId: string, type: NotificationType): Promise<NotificationPreference>;
    /** Encerra a tentativa; o motivo vale para a falha e fica vazio nos demais casos. */
    finish(
        row: MessageDelivery,
        status: MessageDeliveryStatus,
        failureReason?: string,
    ): Promise<void>;
}
export const MESSAGE_DELIVERY_REPOSITORY = Symbol('IMessageDeliveryRepository');
