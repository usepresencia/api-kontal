import { Injectable } from '@nestjs/common';
import type { EventKind, EventRuleSeed } from '@/domain/reminders/event-rule.js';
import type {
    EventRule,
    EventRulePatch,
    IEventRuleRepository,
} from '@/domain/reminders/event-rule.repository.interface.js';
import type { ReminderKind } from '@/domain/reminders/reminder-rule.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const select = {
    id: true,
    companyId: true,
    kind: true,
    event: true,
    isActive: true,
    templateId: true,
} as const;

@Injectable()
export class EventRulePrismaRepository implements IEventRuleRepository {
    constructor(private readonly db: PrismaService) {}

    list(companyId: string): Promise<EventRule[]> {
        return this.db.eventRule.findMany({ where: { companyId }, select });
    }

    async createMany(companyId: string, seeds: EventRuleSeed[]): Promise<void> {
        await this.db.eventRule.createMany({
            data: seeds.map(seed => ({ ...seed, companyId })),
            skipDuplicates: true,
        });
    }

    async update(companyId: string, id: string, patch: EventRulePatch): Promise<EventRule | null> {
        const { count } = await this.db.eventRule.updateMany({
            where: { id, companyId },
            data: patch,
        });
        return count === 0 ? null : this.db.eventRule.findUnique({ where: { id }, select });
    }

    find(companyId: string, kind: ReminderKind, event: EventKind): Promise<EventRule | null> {
        return this.db.eventRule.findUnique({
            where: { companyId_kind_event: { companyId, kind, event } },
            select,
        });
    }
}
