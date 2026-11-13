import type { ReminderTiming } from './reminder-rule.js';

export type ReminderKind = 'PAYABLE' | 'RECEIVABLE';

export interface ReminderRule {
    id: string;
    companyId: string;
    kind: ReminderKind;
    timing: ReminderTiming;
    days: number;
    isActive: boolean;
    templateId: string | null;
}

export interface ReminderRuleInput {
    kind: ReminderKind;
    timing: ReminderTiming;
    days: number;
}

export type ReminderRulePatch = Partial<
    Pick<ReminderRule, 'timing' | 'days' | 'isActive' | 'templateId'>
>;

export interface IReminderRuleRepository {
    list(companyId: string): Promise<ReminderRule[]>;
    /** Insere as regras ignorando as que a empresa já tem. */
    createMany(companyId: string, data: ReminderRuleInput[]): Promise<void>;
    create(companyId: string, data: ReminderRuleInput): Promise<ReminderRule>;
    /** Devolve `null` quando a regra não pertence à empresa. */
    update(companyId: string, id: string, data: ReminderRulePatch): Promise<ReminderRule | null>;
    remove(companyId: string, id: string): Promise<boolean>;
}

export const REMINDER_RULE_REPOSITORY = Symbol('IReminderRuleRepository');
