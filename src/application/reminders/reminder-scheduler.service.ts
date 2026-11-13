import { Inject, Injectable } from '@nestjs/common';
import {
    civilDay,
    reminderEventId,
    targetExpiration,
    type ReminderTimingRule,
} from '@/domain/reminders/reminder-rule.js';
import type { ReminderRule } from '@/domain/reminders/reminder-rule.repository.interface.js';
import {
    REMINDER_SCHEDULE_REPOSITORY,
    type DueTitle,
    type IReminderScheduleRepository,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';

const MS_PER_DAY = 86_400_000;
/** O job roda às 08:00 de São Paulo (UTC-3, sem horário de verão), ou seja, 11:00 UTC. */
const RUN_HOUR_UTC = 11;
const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

function plural(days: number): string {
    return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

function headline(rule: ReminderTimingRule): string {
    if (rule.timing === 'ON_DUE') return 'Conta a pagar vence hoje';
    if (rule.timing === 'BEFORE') return `Conta a pagar vence em ${plural(rule.days)}`;
    return `Conta a pagar venceu há ${plural(rule.days)}`;
}

@Injectable()
export class ReminderSchedulerService {
    constructor(
        @Inject(REMINDER_SCHEDULE_REPOSITORY)
        private readonly repository: IReminderScheduleRepository,
    ) {}

    /** Cria os envios do dia e recupera os da véspera que ficaram sem execução. */
    async run(now: Date): Promise<{ created: number }> {
        const yesterday = new Date(now.getTime() - MS_PER_DAY);
        const yesterdayRun = new Date(civilDay(yesterday).getTime() + RUN_HOUR_UTC * 3_600_000);
        const owners = new Map<string, string[]>();
        let created = 0;
        for (const rule of await this.repository.activeRules()) {
            if (rule.kind !== 'PAYABLE') continue;
            const passes = [
                { at: now, createdBefore: undefined },
                { at: yesterday, createdBefore: yesterdayRun },
            ];
            for (const pass of passes) {
                const expiration = targetExpiration(rule, pass.at);
                const titles = await this.repository.dueTitles(
                    rule.companyId,
                    rule.kind,
                    expiration,
                    pass.createdBefore,
                );
                for (const title of titles) {
                    if (!owners.has(rule.companyId))
                        owners.set(rule.companyId, await this.repository.ownerIds(rule.companyId));
                    for (const userId of owners.get(rule.companyId)!)
                        created += await this.enqueue(rule, title, userId);
                }
            }
        }
        return { created };
    }

    private enqueue(rule: ReminderRule, title: DueTitle, userId: string): Promise<number> {
        return this.repository.enqueue({
            companyId: title.companyId,
            userId,
            type: rule.timing === 'AFTER' ? 'PAYABLE_OVERDUE' : 'PAYABLE_DUE',
            title: headline(rule),
            description: `${title.description} · R$ ${money.format(title.amount)}`,
            eventId: reminderEventId(title.id, rule, userId),
            titleId: title.id,
            ruleId: rule.id,
            expirationSnapshot: title.expirationDate,
        });
    }
}
