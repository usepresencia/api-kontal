import type { ReminderKind } from './reminder-rule.repository.interface.js';
import type { TemplatePurpose } from '@/domain/whatsapp/whatsapp-template.js';

export type EventKind = 'CREATED' | 'SETTLED';

export interface EventRuleSeed {
    kind: ReminderKind;
    event: EventKind;
    isActive: boolean;
}

/** Padrão por empresa: aviso de criação a receber vem desligado, para não surpreender o cliente. */
export const DEFAULT_EVENT_RULES: EventRuleSeed[] = [
    { kind: 'PAYABLE', event: 'CREATED', isActive: true },
    { kind: 'PAYABLE', event: 'SETTLED', isActive: true },
    { kind: 'RECEIVABLE', event: 'CREATED', isActive: false },
    { kind: 'RECEIVABLE', event: 'SETTLED', isActive: true },
];

export function eventPurpose(event: EventKind): TemplatePurpose {
    return event === 'CREATED' ? 'title_created' : 'title_settled';
}

const TYPES = {
    PAYABLE: { CREATED: 'PAYABLE_CREATED', SETTLED: 'PAYABLE_PAID' },
    RECEIVABLE: { CREATED: 'RECEIVABLE_CREATED', SETTLED: 'RECEIVABLE_RECEIVED' },
} as const;

export type EventNotificationType = (typeof TYPES)[ReminderKind][EventKind];

export function eventType(kind: ReminderKind, event: EventKind): EventNotificationType {
    return TYPES[kind][event];
}

export function isEventType(type: string): boolean {
    return Object.values(TYPES).some(group => Object.values<string>(group).includes(type));
}

const TITLES = {
    PAYABLE: { CREATED: 'Nova conta a pagar criada', SETTLED: 'Pagamento realizado' },
    RECEIVABLE: { CREATED: 'Nova conta a receber criada', SETTLED: 'Recebimento confirmado' },
} as const;

export function eventTexts(kind: ReminderKind, event: EventKind): { title: string } {
    return { title: TITLES[kind][event] };
}
