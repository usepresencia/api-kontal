import type { ReminderTiming } from './reminder-rule.js';

export interface CompatibleTemplate {
    id: string;
    name: string;
    bodyText: string;
}

/** Templates de WhatsApp aceitos por uma regra de lembrete, conforme o momento. */
export interface IReminderTemplateCompat {
    compatibleIds(companyId: string, timing: ReminderTiming): Promise<string[]>;
    compatibleTemplates(companyId: string, timing: ReminderTiming): Promise<CompatibleTemplate[]>;
}

export const REMINDER_TEMPLATE_COMPAT = Symbol('IReminderTemplateCompat');

/** Antes e no dia usam a finalidade de vencimento; depois, a de atraso. */
export function reminderPurpose(timing: ReminderTiming): 'reminder_due' | 'reminder_overdue' {
    return timing === 'AFTER' ? 'reminder_overdue' : 'reminder_due';
}
