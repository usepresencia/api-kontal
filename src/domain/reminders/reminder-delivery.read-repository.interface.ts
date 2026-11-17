import type { Page, PageRequest } from '@/domain/pagination.js';

export type ReminderDeliveryStatus = 'SENT' | 'SCHEDULED' | 'CANCELLED' | 'NO_CHANNEL' | 'FAILED';

export interface ReminderDeliveryRow {
    id: string;
    eventId: string;
    type: string;
    channel: 'EMAIL' | 'WHATSAPP';
    /** Estado cru da entrega (`PENDING`, `SENT`, `NO_CHANNEL`...). */
    status: string;
    titleDescription: string | null;
    recipientName: string | null;
    failureReason: string | null;
    createdAt: Date;
    availableAt: Date;
}

export interface IReminderDeliveryReadRepository {
    list(
        companyId: string,
        status: ReminderDeliveryStatus | null,
        request: PageRequest,
    ): Promise<Page<ReminderDeliveryRow>>;
}

export const REMINDER_DELIVERY_READ_REPOSITORY = Symbol('IReminderDeliveryReadRepository');
