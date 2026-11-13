import { Inject, Injectable } from '@nestjs/common';
import { canReceive } from '@/domain/consent/party-consent.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import {
    civilDay,
    reminderEventId,
    targetExpiration,
    type ReminderTimingRule,
} from '@/domain/reminders/reminder-rule.js';
import type {
    ReminderKind,
    ReminderRule,
} from '@/domain/reminders/reminder-rule.repository.interface.js';
import {
    REMINDER_SCHEDULE_REPOSITORY,
    type DueParty,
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

function headline(rule: ReminderTimingRule, kind: ReminderKind): string {
    const subject = kind === 'PAYABLE' ? 'Conta a pagar' : 'Conta a receber';
    if (rule.timing === 'ON_DUE') return `${subject} vence hoje`;
    if (rule.timing === 'BEFORE') return `${subject} vence em ${plural(rule.days)}`;
    return `${subject} venceu há ${plural(rule.days)}`;
}

/** Canais pelos quais a contraparte pode receber: contato válido e consentimento. */
function allowedChannels(party: DueParty): ('EMAIL' | 'WHATSAPP')[] {
    const channels: ('EMAIL' | 'WHATSAPP')[] = [];
    if (party.email.trim() && canReceive('EMAIL', party.emailConsent)) channels.push('EMAIL');
    if (normalizeWhatsAppPhone(party.phone) && canReceive('WHATSAPP', party.whatsappConsent))
        channels.push('WHATSAPP');
    return channels;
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
                    if (rule.kind === 'RECEIVABLE') {
                        created += await this.enqueueForParty(rule, title);
                        continue;
                    }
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
            title: headline(rule, rule.kind),
            description: `${title.description} · R$ ${money.format(title.amount)}`,
            eventId: reminderEventId(title.id, rule, userId),
            titleId: title.id,
            ruleId: rule.id,
            expirationSnapshot: title.expirationDate,
        });
    }

    private async enqueueForParty(rule: ReminderRule, title: DueTitle): Promise<number> {
        const channels = allowedChannels(title.party);
        const base = {
            companyId: title.companyId,
            partyId: title.party.id,
            type:
                rule.timing === 'AFTER'
                    ? ('RECEIVABLE_OVERDUE' as const)
                    : ('RECEIVABLE_DUE' as const),
            title: headline(rule, rule.kind),
            description: `${title.description} · R$ ${money.format(title.amount)}`,
            eventId: reminderEventId(title.id, rule, title.party.id),
            titleId: title.id,
            ruleId: rule.id,
            expirationSnapshot: title.expirationDate,
        };
        if (channels.length === 0)
            return this.repository.enqueueForParty({ ...base, channel: 'EMAIL', noChannel: true });
        let created = 0;
        for (const channel of channels)
            created += await this.repository.enqueueForParty({ ...base, channel });
        return created;
    }
}
