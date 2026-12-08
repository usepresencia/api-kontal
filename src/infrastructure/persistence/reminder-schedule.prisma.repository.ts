import { Injectable } from '@nestjs/common';
import type { ChargeStatus } from '@/domain/asaas/title-charge.repository.interface.js';
import type {
    ReminderKind,
    ReminderRule,
} from '@/domain/reminders/reminder-rule.repository.interface.js';
import type {
    DueTitle,
    EventTitle,
    IReminderScheduleRepository,
    PartyReminderEnqueueInput,
    ReminderEnqueueInput,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';
import { deterministicUuid } from '@/utils/deterministic-uuid.js';
import { PrismaService } from './prisma.service.js';

const CHANNELS = ['EMAIL', 'WHATSAPP'] as const;
/** Padrão dos avisos de vencimento: no app e por e-mail; o WhatsApp o usuário liga. */
const DEFAULT_PREFERENCE = { inApp: true, email: true, whatsapp: false };

/** Cobranças em aberto: só com uma delas o cliente recebe lembrete, que leva o link de pagamento. */
const ACTIVE_CHARGE: ChargeStatus[] = ['PENDING', 'OVERDUE'];

@Injectable()
export class ReminderSchedulePrismaRepository implements IReminderScheduleRepository {
    constructor(private readonly db: PrismaService) {}

    activeRules(): Promise<ReminderRule[]> {
        return this.db.reminderRule.findMany({
            where: { isActive: true, company: { isActive: true } },
            select: {
                id: true,
                companyId: true,
                kind: true,
                timing: true,
                days: true,
                isActive: true,
                templateId: true,
            },
        });
    }

    async dueTitles(
        companyId: string,
        kind: ReminderKind,
        expirationDate: Date,
        createdBefore?: Date,
    ): Promise<DueTitle[]> {
        const rows = await this.db.title.findMany({
            where: {
                companyId,
                status: 'OPEN',
                type: kind === 'PAYABLE' ? 'EXPENSE' : 'INCOME',
                ...(kind === 'RECEIVABLE' ? { charge: { status: { in: ACTIVE_CHARGE } } } : {}),
                expirationDate,
                ...(createdBefore ? { createdAt: { lt: createdBefore } } : {}),
            },
            select: {
                id: true,
                companyId: true,
                description: true,
                amount: true,
                expirationDate: true,
                partyId: true,
                party: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true,
                        consents: { select: { channel: true, status: true } },
                    },
                },
            },
        });
        return rows.map(({ party, ...row }) => ({
            ...row,
            amount: Number(row.amount),
            party: {
                id: party.id,
                name: party.name,
                email: party.email,
                phone: party.phone,
                emailConsent: party.consents.find(c => c.channel === 'EMAIL')?.status ?? null,
                whatsappConsent: party.consents.find(c => c.channel === 'WHATSAPP')?.status ?? null,
            },
        }));
    }

    async titleForEvent(companyId: string, titleId: string): Promise<EventTitle | null> {
        const row = await this.db.title.findFirst({
            where: { id: titleId, companyId },
            select: {
                id: true,
                companyId: true,
                type: true,
                description: true,
                amount: true,
                expirationDate: true,
                partyId: true,
                party: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true,
                        consents: { select: { channel: true, status: true } },
                    },
                },
            },
        });
        if (!row) return null;
        const { party, type, ...rest } = row;
        return {
            ...rest,
            kind: type === 'EXPENSE' ? 'PAYABLE' : 'RECEIVABLE',
            amount: Number(rest.amount),
            party: {
                id: party.id,
                name: party.name,
                email: party.email,
                phone: party.phone,
                emailConsent: party.consents.find(c => c.channel === 'EMAIL')?.status ?? null,
                whatsappConsent: party.consents.find(c => c.channel === 'WHATSAPP')?.status ?? null,
            },
        };
    }

    async ownerIds(companyId: string): Promise<string[]> {
        const rows = await this.db.membership.findMany({
            where: { companyId, role: 'OWNER', isActive: true },
            select: { userId: true },
        });
        return rows.map(row => row.userId);
    }

    enqueue(input: ReminderEnqueueInput): Promise<number> {
        return this.db.$transaction(async tx => {
            const stored = await tx.notificationPreference.findUnique({
                where: { userId_type: { userId: input.userId, type: input.type } },
            });
            const preference = stored ?? DEFAULT_PREFERENCE;
            if (preference.inApp)
                await tx.notification.createMany({
                    data: [
                        {
                            id: deterministicUuid(input.eventId),
                            userId: input.userId,
                            companyId: input.companyId,
                            title: input.title,
                            description: input.description,
                            type: input.type,
                            titleId: input.titleId ?? null,
                        },
                    ],
                    skipDuplicates: true,
                });
            let created = 0;
            for (const channel of CHANNELS) {
                if (channel === 'EMAIL' ? !preference.email : !preference.whatsapp) continue;
                const result = await tx.notificationDelivery.createMany({
                    data: [
                        {
                            eventId: input.eventId,
                            channel,
                            userId: input.userId,
                            companyId: input.companyId,
                            type: input.type,
                            title: input.title,
                            description: input.description,
                            titleId: input.titleId ?? null,
                            ruleId: input.ruleId,
                            templateId: input.templateId ?? null,
                            amount: input.amount,
                            expirationSnapshot: input.expirationSnapshot ?? null,
                        },
                    ],
                    skipDuplicates: true,
                });
                created += result.count;
            }
            return created;
        });
    }

    async enqueueForParty(input: PartyReminderEnqueueInput): Promise<number> {
        const result = await this.db.notificationDelivery.createMany({
            data: [
                {
                    eventId: input.eventId,
                    channel: input.channel,
                    userId: null,
                    partyId: input.partyId,
                    companyId: input.companyId,
                    type: input.type,
                    title: input.title,
                    description: input.description,
                    titleId: input.titleId,
                    ruleId: input.ruleId,
                    templateId: input.templateId ?? null,
                    amount: input.amount,
                    expirationSnapshot: input.expirationSnapshot,
                    status: input.noChannel ? 'NO_CHANNEL' : 'PENDING',
                },
            ],
            skipDuplicates: true,
        });
        return result.count;
    }
}
