import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    DEFAULT_EVENT_RULES,
    eventTexts,
    eventType,
    type EventKind,
} from '@/domain/reminders/event-rule.js';
import {
    EVENT_RULE_REPOSITORY,
    type IEventRuleRepository,
} from '@/domain/reminders/event-rule.repository.interface.js';
import { allowedChannels } from '@/domain/reminders/party-channels.js';
import {
    REMINDER_SCHEDULE_REPOSITORY,
    type EventTitle,
    type IReminderScheduleRepository,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';

const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

export interface SettlementInfo {
    entryId: string;
    /** Valor pago, em reais. */
    amount: number;
    paidAt: Date;
}

/** Avisa o dono ou o cliente quando um título é criado ou recebe uma baixa. Nunca interrompe quem o chama. */
@Injectable()
export class MovementNotifierService {
    private readonly logger = new Logger(MovementNotifierService.name);

    constructor(
        @Inject(EVENT_RULE_REPOSITORY) private readonly rules: IEventRuleRepository,
        @Inject(REMINDER_SCHEDULE_REPOSITORY)
        private readonly schedule: IReminderScheduleRepository,
    ) {}

    async titleCreated(companyId: string, titleId: string): Promise<void> {
        await this.safely(() => this.notify(companyId, titleId, 'CREATED'));
    }

    async titleSettled(
        companyId: string,
        titleId: string,
        settlement: SettlementInfo,
    ): Promise<void> {
        await this.safely(() => this.notify(companyId, titleId, 'SETTLED', settlement));
    }

    private async safely(work: () => Promise<void>) {
        try {
            await work();
        } catch {
            this.logger.warn('Não foi possível enviar o aviso de movimentação.');
        }
    }

    private async notify(
        companyId: string,
        titleId: string,
        event: EventKind,
        settlement?: SettlementInfo,
    ): Promise<void> {
        const title = await this.schedule.titleForEvent(companyId, titleId);
        if (!title) return;
        const rule = await this.rules.find(companyId, title.kind, event);
        const active =
            rule?.isActive ??
            DEFAULT_EVENT_RULES.find(seed => seed.kind === title.kind && seed.event === event)!
                .isActive;
        if (!active) return;
        const amount = settlement?.amount ?? title.amount;
        const eventKey = settlement
            ? `${titleId}:${event}:${settlement.entryId}`
            : `${titleId}:${event}`;
        const base = {
            companyId,
            titleId,
            title: eventTexts(title.kind, event).title,
            description: `${title.description} · R$ ${money.format(amount)}`,
            amount,
            expirationSnapshot: settlement?.paidAt ?? title.expirationDate,
        };
        if (title.kind === 'PAYABLE')
            await this.toOwners(title, event, eventKey, {
                ...base,
                templateId: rule?.templateId ?? null,
            });
        else await this.toParty(title, event, eventKey, base, rule?.templateId ?? null);
    }

    private async toOwners(
        title: EventTitle,
        event: EventKind,
        eventKey: string,
        base: Omit<
            Parameters<IReminderScheduleRepository['enqueue']>[0],
            'userId' | 'eventId' | 'type'
        >,
    ) {
        for (const userId of await this.schedule.ownerIds(title.companyId))
            await this.schedule.enqueue({
                ...base,
                userId,
                type: eventType('PAYABLE', event) as 'PAYABLE_CREATED' | 'PAYABLE_PAID',
                eventId: `${eventKey}:${userId}`,
            });
    }

    private async toParty(
        title: EventTitle,
        event: EventKind,
        eventKey: string,
        base: {
            companyId: string;
            titleId: string;
            title: string;
            description: string;
            amount: number;
            expirationSnapshot: Date;
        },
        templateId: string | null,
    ) {
        const channels = allowedChannels(title.party);
        const shared = {
            ...base,
            partyId: title.party.id,
            type: eventType('RECEIVABLE', event) as 'RECEIVABLE_CREATED' | 'RECEIVABLE_RECEIVED',
            eventId: `${eventKey}:${title.party.id}`,
            templateId,
        };
        if (channels.length === 0) {
            await this.schedule.enqueueForParty({ ...shared, channel: 'EMAIL', noChannel: true });
            return;
        }
        for (const channel of channels) await this.schedule.enqueueForParty({ ...shared, channel });
    }
}
