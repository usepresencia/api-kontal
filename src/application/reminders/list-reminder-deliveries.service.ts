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
    kind: ReminderKind | null;
    /** Momento e dias do lembrete; null nos demais envios. */
    timing: ReminderTiming | null;
    days: number | null;
    /** O que foi enviado, como a tela mostra. */
    label: string;
    recipientLabel: string;
    failureReason: string | null;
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

const REMINDER_TYPES = new Set([
    'PAYABLE_DUE',
    'PAYABLE_OVERDUE',
    'RECEIVABLE_DUE',
    'RECEIVABLE_OVERDUE',
]);
const EVENT_LABELS: Record<string, string> = {
    PAYABLE_CREATED: 'título criado',
    RECEIVABLE_CREATED: 'título criado',
    PAYABLE_PAID: 'pagamento confirmado',
    RECEIVABLE_RECEIVED: 'recebimento confirmado',
};
const plural = (days: number) => `${days} dia${days === 1 ? '' : 's'}`;

/** O momento e os dias do lembrete estão no eventId (`título:momento:dias:destinatário`). */
function parseEvent(eventId: string): { timing: ReminderTiming; days: number } {
    const [, timing, days] = eventId.split(':');
    return { timing: timing as ReminderTiming, days: Number(days) };
}

function timingLabel(timing: ReminderTiming, days: number): string {
    if (timing === 'ON_DUE') return 'vence hoje';
    return timing === 'BEFORE' ? `vence em ${plural(days)}` : `venceu há ${plural(days)}`;
}

/** Tipo, momento, dias e rótulo do envio. */
function summarize(row: ReminderDeliveryRow) {
    if (row.type === 'CONSENT_REQUEST')
        return { kind: null, timing: null, days: null, label: 'Pedido de consentimento' };
    const kind: ReminderKind = row.type.startsWith('PAYABLE') ? 'PAYABLE' : 'RECEIVABLE';
    const kindLabel = kind === 'PAYABLE' ? 'Conta a pagar' : 'Conta a receber';
    if (REMINDER_TYPES.has(row.type)) {
        const { timing, days } = parseEvent(row.eventId);
        return { kind, timing, days, label: `${kindLabel} · ${timingLabel(timing, days)}` };
    }
    return {
        kind,
        timing: null,
        days: null,
        label: `${kindLabel} · ${EVENT_LABELS[row.type] ?? 'aviso'}`,
    };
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
            ...summarize(row),
            recipientLabel: row.recipientName ?? '—',
            failureReason: row.failureReason,
            channel: row.channel,
            status: mapped,
            at: mapped === 'SCHEDULED' ? row.availableAt : row.createdAt,
        };
    }
}
