import type { TemplatePurpose } from '@/domain/whatsapp/whatsapp-template.js';
import type { ReminderTiming } from './reminder-rule.js';

export interface CompatibleTemplate {
    id: string;
    name: string;
    bodyText: string;
    /** Campos que o template pede e que podem faltar neste uso. */
    warnings: string[];
}

/** Templates de WhatsApp aceitos por uma regra de lembrete, conforme o momento. */
export interface IReminderTemplateCompat {
    compatibleIds(companyId: string, timing: ReminderTiming): Promise<string[]>;
    compatibleTemplates(companyId: string, timing: ReminderTiming): Promise<CompatibleTemplate[]>;
    /** Mesma consulta por finalidade, para os avisos de movimentação. */
    compatibleIdsFor(companyId: string, purpose: TemplatePurpose): Promise<string[]>;
    compatibleTemplatesFor(
        companyId: string,
        purpose: TemplatePurpose,
    ): Promise<CompatibleTemplate[]>;
}

export const REMINDER_TEMPLATE_COMPAT = Symbol('IReminderTemplateCompat');

/** Antes e no dia usam a finalidade de vencimento; depois, a de atraso. */
export function reminderPurpose(timing: ReminderTiming): 'reminder_due' | 'reminder_overdue' {
    return timing === 'AFTER' ? 'reminder_overdue' : 'reminder_due';
}
