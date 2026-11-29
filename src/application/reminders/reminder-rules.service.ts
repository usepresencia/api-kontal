import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    REMINDER_RULE_REPOSITORY,
    type IReminderRuleRepository,
    type ReminderRule,
    type ReminderRuleInput,
    type ReminderRulePatch,
} from '@/domain/reminders/reminder-rule.repository.interface.js';
import { validateRule } from '@/domain/reminders/reminder-rule.js';
import type { ReminderTiming } from '@/domain/reminders/reminder-rule.js';
import {
    REMINDER_TEMPLATE_COMPAT,
    reminderPurpose,
    type CompatibleTemplate,
    type IReminderTemplateCompat,
} from '@/domain/reminders/reminder-template-compat.port.js';

const MAX_RULES_PER_KIND = 5;
const TIMING_ORDER = { BEFORE: 0, ON_DUE: 1, AFTER: 2 } as const;

const DEFAULT_RULES: ReminderRuleInput[] = [
    { kind: 'PAYABLE', timing: 'BEFORE', days: 3 },
    { kind: 'PAYABLE', timing: 'ON_DUE', days: 0 },
    { kind: 'RECEIVABLE', timing: 'BEFORE', days: 3 },
    { kind: 'RECEIVABLE', timing: 'ON_DUE', days: 0 },
    { kind: 'RECEIVABLE', timing: 'AFTER', days: 3 },
];

/** Antes do vencimento do mais distante ao mais próximo, depois o dia, depois os atrasos. */
function byOrder(a: ReminderRule, b: ReminderRule): number {
    if (a.kind !== b.kind) return a.kind === 'PAYABLE' ? -1 : 1;
    if (a.timing !== b.timing) return TIMING_ORDER[a.timing] - TIMING_ORDER[b.timing];
    return a.timing === 'BEFORE' ? b.days - a.days : a.days - b.days;
}

@Injectable()
export class ReminderRulesService {
    constructor(
        @Inject(REMINDER_RULE_REPOSITORY) private readonly repository: IReminderRuleRepository,
        @Inject(REMINDER_TEMPLATE_COMPAT) private readonly templates: IReminderTemplateCompat,
    ) {}

    /** Templates que a regra pode usar no momento informado. */
    compatibleTemplates(companyId: string, timing: ReminderTiming): Promise<CompatibleTemplate[]> {
        return this.templates.compatibleTemplates(companyId, timing);
    }

    compatibleTemplateIds(companyId: string, timing: ReminderTiming): Promise<string[]> {
        return this.templates.compatibleIds(companyId, timing);
    }

    /** Lista as regras da empresa e cria o padrão na primeira consulta. */
    async list(companyId: string): Promise<ReminderRule[]> {
        let rules = await this.repository.list(companyId);
        if (rules.length === 0) {
            await this.repository.createMany(companyId, DEFAULT_RULES);
            rules = await this.repository.list(companyId);
        }
        return [...rules].sort(byOrder);
    }

    async create(companyId: string, input: ReminderRuleInput): Promise<ReminderRule> {
        this.assertValid(input);
        const rules = await this.list(companyId);
        if (rules.filter(rule => rule.kind === input.kind).length >= MAX_RULES_PER_KIND)
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                `Use no máximo ${MAX_RULES_PER_KIND} regras por tipo.`,
            );
        this.assertUnique(rules, input);
        return this.repository.create(companyId, input);
    }

    async update(companyId: string, id: string, patch: ReminderRulePatch): Promise<ReminderRule> {
        const rules = await this.list(companyId);
        const current = rules.find(rule => rule.id === id);
        if (!current) throw this.notFound();
        const next = { ...current, ...patch };
        this.assertValid(next);
        this.assertUnique(
            rules.filter(rule => rule.id !== id),
            next,
        );
        const templateId = await this.resolveTemplate(companyId, current, next, patch);
        const updated = await this.repository.update(companyId, id, { ...patch, templateId });
        if (!updated) throw this.notFound();
        return updated;
    }

    async remove(companyId: string, id: string): Promise<void> {
        if (!(await this.repository.remove(companyId, id))) throw this.notFound();
    }

    /** Valida a escolha do template; mudar de finalidade sem escolher outro limpa o anterior. */
    private async resolveTemplate(
        companyId: string,
        current: ReminderRule,
        next: ReminderRule,
        patch: ReminderRulePatch,
    ): Promise<string | null> {
        if (patch.templateId === null) return null;
        if (patch.templateId !== undefined) {
            const allowed = await this.templates.compatibleIds(companyId, next.timing);
            if (!allowed.includes(patch.templateId))
                throw new DomainError(
                    ErrorCode.VALIDATION_ERROR,
                    'Esse template não serve para este momento do lembrete.',
                );
            return patch.templateId;
        }
        return reminderPurpose(current.timing) === reminderPurpose(next.timing)
            ? current.templateId
            : null;
    }

    private assertValid(rule: { timing: ReminderRule['timing']; days: number }) {
        const result = validateRule(rule);
        if (!result.ok) throw new DomainError(ErrorCode.VALIDATION_ERROR, result.message);
    }

    private assertUnique(rules: ReminderRule[], candidate: ReminderRuleInput) {
        const repeated = rules.some(
            rule =>
                rule.kind === candidate.kind &&
                rule.timing === candidate.timing &&
                rule.days === candidate.days,
        );
        if (repeated)
            throw new DomainError(ErrorCode.CONFLICT, 'Já existe uma regra com esse momento.');
    }

    private notFound() {
        return new DomainError(ErrorCode.NOT_FOUND, 'Regra de lembrete não encontrada.');
    }
}
