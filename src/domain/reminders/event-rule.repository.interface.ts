import type { EventKind, EventRuleSeed } from './event-rule.js';
import type { ReminderKind } from './reminder-rule.repository.interface.js';

export interface EventRule {
    id: string;
    companyId: string;
    kind: ReminderKind;
    event: EventKind;
    isActive: boolean;
    templateId: string | null;
}

export type EventRulePatch = Partial<Pick<EventRule, 'isActive' | 'templateId'>>;

export interface IEventRuleRepository {
    list(companyId: string): Promise<EventRule[]>;
    /** Cria as regras que a empresa ainda não tem, sem alterar as existentes. */
    createMany(companyId: string, seeds: EventRuleSeed[]): Promise<void>;
    update(companyId: string, id: string, patch: EventRulePatch): Promise<EventRule | null>;
    find(companyId: string, kind: ReminderKind, event: EventKind): Promise<EventRule | null>;
}

export const EVENT_RULE_REPOSITORY = Symbol('IEventRuleRepository');
