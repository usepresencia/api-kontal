import { Inject, Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '@/domain/pagination.js';
import {
    REMINDER_DELIVERY_READ_REPOSITORY,
    type IReminderDeliveryReadRepository,
    type ReminderDeliveryRow,
    type ReminderDeliveryStatus,
} from '@/domain/reminders/reminder-delivery.read-repository.interface.js';
import type { ReminderKind } from '@/domain/reminders/reminder-rule.repository.interface.js';
import type { ReminderTiming } from '@/domain/reminders/reminder-rule.js';

export interface ReminderDeliveryItem {
    id: string;
    titleDescription: string | null;
    kind: ReminderKind;
    timing: ReminderTiming;
    days: number;
    recipientLabel: string;
    channel: 'EMAIL' | 'WHATSAPP';
    status: ReminderDeliveryStatus;
    at: Date;
}

const PENDING = new Set(['PENDING', 'SENDING', 'RETRYING']);

function toStatus(raw: string): ReminderDeliveryStatus {
    if (PENDING.has(raw)) return 'SCHEDULED';
    if (raw === 'SENT' || raw === 'CANCELLED' || raw === 'FAILED' || raw === 'NO_CHANNEL')
        return raw;
    return 'FAILED';
}

/** O momento e os dias estão no eventId (`título:momento:dias:destinatário`). */
function parseEvent(eventId: string): { timing: ReminderTiming; days: number } {
    const [, timing, days] = eventId.split(':');
    return { timing: timing as ReminderTiming, days: Number(days) };
}

@Injectable()
export class ListReminderDeliveriesService {
    constructor(
        @Inject(REMINDER_DELIVERY_READ_REPOSITORY)
        private readonly repository: IReminderDeliveryReadRepository,
    ) {}

    async list(
        companyId: string,
        status: ReminderDeliveryStatus | null,
        request: PageRequest,
    ): Promise<Page<ReminderDeliveryItem>> {
        const page = await this.repository.list(companyId, status, request);
        return { ...page, items: page.items.map(row => this.toItem(row)) };
    }

    private toItem(row: ReminderDeliveryRow): ReminderDeliveryItem {
        const mapped = toStatus(row.status);
        return {
            id: row.id,
            titleDescription: row.titleDescription,
            kind: row.type.startsWith('PAYABLE') ? 'PAYABLE' : 'RECEIVABLE',
            ...parseEvent(row.eventId),
            recipientLabel: row.recipientName ?? '—',
            channel: row.channel,
            status: mapped,
            at: mapped === 'SCHEDULED' ? row.availableAt : row.createdAt,
        };
    }
}
