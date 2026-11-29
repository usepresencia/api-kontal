import { Injectable } from '@nestjs/common';
import type {
    IReminderRuleRepository,
    ReminderRule,
    ReminderRuleInput,
    ReminderRulePatch,
} from '@/domain/reminders/reminder-rule.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const select = {
    id: true,
    companyId: true,
    kind: true,
    timing: true,
    days: true,
    isActive: true,
    templateId: true,
} as const;

@Injectable()
export class ReminderRulePrismaRepository implements IReminderRuleRepository {
    constructor(private readonly db: PrismaService) {}

    list(companyId: string): Promise<ReminderRule[]> {
        return this.db.reminderRule.findMany({ where: { companyId }, select });
    }

    async createMany(companyId: string, data: ReminderRuleInput[]): Promise<void> {
        await this.db.reminderRule.createMany({
            data: data.map(item => ({ ...item, companyId })),
            skipDuplicates: true,
        });
    }

    create(companyId: string, data: ReminderRuleInput): Promise<ReminderRule> {
        return this.db.reminderRule.create({ data: { ...data, companyId }, select });
    }

    async update(
        companyId: string,
        id: string,
        data: ReminderRulePatch,
    ): Promise<ReminderRule | null> {
        const { count } = await this.db.reminderRule.updateMany({ where: { id, companyId }, data });
        if (count === 0) return null;
        return this.db.reminderRule.findUnique({ where: { id }, select });
    }

    async remove(companyId: string, id: string): Promise<boolean> {
        const { count } = await this.db.reminderRule.deleteMany({ where: { id, companyId } });
        return count > 0;
    }
}
