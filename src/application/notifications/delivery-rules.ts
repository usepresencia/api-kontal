import { isEventType } from '@/domain/reminders/event-rule.js';
import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import type { NotificationType } from '@/domain/notifications/notification.repository.interface.js';
import type { TemplateUse } from '@/domain/whatsapp/whatsapp-template.js';

/** Resultado de uma tentativa de envio: o estado final e, quando houver, o motivo para o histórico. */
export interface DeliveryOutcome {
    status: 'SENT' | 'CANCELLED';
    reason?: string;
}

export const CANCELLED: DeliveryOutcome = { status: 'CANCELLED' };
export const SENT: DeliveryOutcome = { status: 'SENT' };

/** Uso do template para cada tipo de aviso de título ao cliente. */
export const USE_BY_TYPE: Partial<Record<NotificationType, TemplateUse>> = {
    PAYABLE_DUE: 'reminder_due',
    RECEIVABLE_DUE: 'reminder_due',
    PAYABLE_OVERDUE: 'reminder_overdue',
    RECEIVABLE_OVERDUE: 'reminder_overdue',
    PAYABLE_CREATED: 'title_created',
    RECEIVABLE_CREATED: 'title_created',
    PAYABLE_PAID: 'title_settled',
    RECEIVABLE_RECEIVED: 'title_settled',
};

/** Uso do template para cada tipo de aviso de título ao membro da empresa. */
export const MEMBER_USE_BY_TYPE: Partial<Record<NotificationType, TemplateUse>> = {
    PAYABLE_DUE: 'member_reminder_due',
    RECEIVABLE_DUE: 'member_reminder_due',
    PAYABLE_OVERDUE: 'member_reminder_overdue',
    RECEIVABLE_OVERDUE: 'member_reminder_overdue',
    PAYABLE_CREATED: 'member_title_created',
    RECEIVABLE_CREATED: 'member_title_created',
    PAYABLE_PAID: 'member_title_settled',
    RECEIVABLE_RECEIVED: 'member_title_settled',
    MOVEMENT_PENDING: 'member_movement_pending',
};

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Indica se o lembrete segue válido: título em aberto, mesmo vencimento e regra ativa. */
export function reminderStillValid(row: MessageDelivery): boolean {
    if (!row.titleId) return true;
    if (isEventType(row.type) || row.type === 'SETTLEMENT_PENDING') return row.titleRecord !== null;
    return (
        row.titleRecord?.status === 'OPEN' &&
        !!row.expirationSnapshot &&
        dayOf(row.titleRecord.expirationDate) === dayOf(row.expirationSnapshot) &&
        row.rule?.isActive === true
    );
}

/** Id do template escolhido para o envio, o da própria entrega ou o da regra. */
export const ownerTemplateId = (row: MessageDelivery) =>
    row.templateId ?? row.rule?.templateId ?? null;
