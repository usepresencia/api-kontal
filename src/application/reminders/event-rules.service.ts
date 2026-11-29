import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    DEFAULT_EVENT_RULES,
    eventPurpose,
    type EventKind,
} from '@/domain/reminders/event-rule.js';
import {
    EVENT_RULE_REPOSITORY,
    type EventRule,
    type EventRulePatch,
    type IEventRuleRepository,
} from '@/domain/reminders/event-rule.repository.interface.js';
import {
    REMINDER_TEMPLATE_COMPAT,
    type CompatibleTemplate,
    type IReminderTemplateCompat,
} from '@/domain/reminders/reminder-template-compat.port.js';

const KIND_ORDER = { PAYABLE: 0, RECEIVABLE: 1 } as const;
const EVENT_ORDER = { CREATED: 0, SETTLED: 1 } as const;

/** Avisos de movimentação (título criado, baixa) de cada empresa. */
@Injectable()
export class EventRulesService {
    constructor(
        @Inject(EVENT_RULE_REPOSITORY) private readonly repository: IEventRuleRepository,
        @Inject(REMINDER_TEMPLATE_COMPAT) private readonly templates: IReminderTemplateCompat,
    ) {}

    /** Lista as regras e cria o padrão na primeira consulta. */
    async list(companyId: string): Promise<EventRule[]> {
        await this.repository.createMany(companyId, DEFAULT_EVENT_RULES);
        const rules = await this.repository.list(companyId);
        return [...rules].sort(
            (a, b) =>
                KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
                EVENT_ORDER[a.event] - EVENT_ORDER[b.event],
        );
    }

    compatibleTemplates(companyId: string, event: EventKind): Promise<CompatibleTemplate[]> {
        return this.templates.compatibleTemplatesFor(companyId, eventPurpose(event));
    }

    async update(companyId: string, id: string, patch: EventRulePatch): Promise<EventRule> {
        if (Object.keys(patch).length === 0)
            throw new DomainError(ErrorCode.VALIDATION_ERROR, 'Informe ao menos um campo.');
        const current = (await this.list(companyId)).find(rule => rule.id === id);
        if (!current) throw this.notFound();
        if (patch.templateId) {
            const allowed = await this.templates.compatibleIdsFor(
                companyId,
                eventPurpose(current.event),
            );
            if (!allowed.includes(patch.templateId))
                throw new DomainError(
                    ErrorCode.VALIDATION_ERROR,
                    'Esse template não serve para este aviso.',
                );
        }
        const updated = await this.repository.update(companyId, id, patch);
        if (!updated) throw this.notFound();
        return updated;
    }

    private notFound() {
        return new DomainError(ErrorCode.NOT_FOUND, 'Aviso não encontrado.');
    }
}
