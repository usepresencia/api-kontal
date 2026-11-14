export type ReminderTiming = 'BEFORE' | 'ON_DUE' | 'AFTER';

export interface ReminderTimingRule {
    timing: ReminderTiming;
    days: number;
}

export type RuleValidation = { ok: true } | { ok: false; message: string };

const MAX_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const TIME_ZONE = 'America/Sao_Paulo';

/** Dia civil de São Paulo do instante informado, como meia-noite UTC dessa data. */
export function civilDay(instant: Date): Date {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(instant);
    return new Date(`${parts}T00:00:00.000Z`);
}

/** Vencimento dos títulos que a regra dispara no dia de hoje. */
export function targetExpiration(rule: ReminderTimingRule, today: Date): Date {
    const base = civilDay(today).getTime();
    if (rule.timing === 'BEFORE') return new Date(base + rule.days * MS_PER_DAY);
    if (rule.timing === 'AFTER') return new Date(base - rule.days * MS_PER_DAY);
    return new Date(base);
}

/** Identidade do envio: o mesmo título e a mesma regra nunca geram dois eventos. */
export function reminderEventId(
    titleId: string,
    rule: ReminderTimingRule,
    recipientId?: string,
): string {
    const base = `${titleId}:${rule.timing}:${rule.days}`;
    return recipientId ? `${base}:${recipientId}` : base;
}

export function validateRule(rule: ReminderTimingRule): RuleValidation {
    if (rule.timing === 'ON_DUE')
        return rule.days === 0
            ? { ok: true }
            : { ok: false, message: 'No dia do vencimento não usa dias.' };
    if (!Number.isInteger(rule.days) || rule.days < 1 || rule.days > MAX_DAYS)
        return { ok: false, message: `Informe de 1 a ${MAX_DAYS} dias.` };
    return { ok: true };
}
