import type { NotificationType } from './notification.repository.interface.js';
export interface NotificationPreference {
    type: NotificationType;
    inApp: boolean;
    email: boolean;
    whatsapp: boolean;
}
export function defaultNotificationPreference(type: NotificationType): NotificationPreference {
    const reminder =
        type.startsWith('PAYABLE_') ||
        type.startsWith('RECEIVABLE_') ||
        type === 'SETTLEMENT_PENDING' ||
        type === 'MOVEMENT_PENDING';
    return {
        type,
        inApp: true,
        email: type === 'INVITATION_RECEIVED' || reminder,
        whatsapp: false,
    };
}
/** Tipos que o usuário configura; os avisos de recebimento vão à contraparte, não a ele. */
export const USER_PREFERENCE_TYPES = [
    'INFO',
    'INVITATION_RECEIVED',
    'INVITATION_ACCEPTED',
    'PAYABLE_DUE',
    'PAYABLE_OVERDUE',
    'PAYABLE_CREATED',
    'PAYABLE_PAID',
] as const satisfies readonly NotificationType[];
interface NotificationRecipient {
    id: string;
    email: string;
    name: string;
    phone: string | null;
}
export interface INotificationPreferences {
    list(userId: string): Promise<NotificationPreference[]>;
    save(userId: string, preferences: NotificationPreference[]): Promise<void>;
    recipient(
        email: string,
        type: NotificationType,
        channel: 'EMAIL' | 'WHATSAPP',
    ): Promise<NotificationRecipient | null>;
}
export const NOTIFICATION_PREFERENCES = Symbol('INotificationPreferences');
