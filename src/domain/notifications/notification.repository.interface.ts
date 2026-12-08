import type { Page, PageRequest } from '@/domain/pagination.js';
export const NotificationType = {
    INFO: 'INFO',
    INVITATION_RECEIVED: 'INVITATION_RECEIVED',
    INVITATION_ACCEPTED: 'INVITATION_ACCEPTED',
    PAYABLE_DUE: 'PAYABLE_DUE',
    PAYABLE_OVERDUE: 'PAYABLE_OVERDUE',
    RECEIVABLE_DUE: 'RECEIVABLE_DUE',
    RECEIVABLE_OVERDUE: 'RECEIVABLE_OVERDUE',
    PAYABLE_CREATED: 'PAYABLE_CREATED',
    PAYABLE_PAID: 'PAYABLE_PAID',
    RECEIVABLE_CREATED: 'RECEIVABLE_CREATED',
    RECEIVABLE_RECEIVED: 'RECEIVABLE_RECEIVED',
    SETTLEMENT_PENDING: 'SETTLEMENT_PENDING',
    MOVEMENT_PENDING: 'MOVEMENT_PENDING',
    CONSENT_REQUEST: 'CONSENT_REQUEST',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];
interface UserNotification {
    id: string;
    title: string;
    description: string;
    type: NotificationType;
    /** Título que originou o aviso, quando houver; leva o usuário direto aos detalhes. */
    titleId: string | null;
    createdAt: Date;
    readAt: Date | null;
}
export interface NotificationInput {
    userId: string;
    companyId: string;
    title: string;
    description: string;
    type: NotificationType;
}
export interface NotificationPage extends Page<UserNotification> {
    unreadCount: number;
}
export interface NotificationFilter {
    unreadOnly?: boolean;
}
export interface INotificationRepository {
    list(
        userId: string,
        companyId: string,
        page: PageRequest,
        filter: NotificationFilter,
    ): Promise<NotificationPage>;
    markAllRead(userId: string, companyId: string): Promise<void>;
    markRead(userId: string, companyId: string, notificationId: string): Promise<void>;
}
export const NOTIFICATION_REPOSITORY = Symbol('INotificationRepository');
