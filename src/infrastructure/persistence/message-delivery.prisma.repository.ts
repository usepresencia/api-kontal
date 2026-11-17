import { Injectable } from '@nestjs/common';
import type {
    IMessageDeliveryRepository,
    MessageDelivery,
    MessageDeliveryStatus,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import type { NotificationType } from '@/domain/notifications/notification.repository.interface.js';
import { defaultNotificationPreference } from '@/domain/notifications/notification-preference.interface.js';
import { aggregateInvitationDelivery } from './invitation-delivery-status.js';
import { PrismaService } from './prisma.service.js';
@Injectable()
export class MessageDeliveryPrismaRepository implements IMessageDeliveryRepository {
    constructor(private readonly db: PrismaService) {}
    async claim(id: string): Promise<MessageDelivery | null> {
        const claimed = await this.db.notificationDelivery.updateMany({
            where: {
                id,
                attempts: { lt: 3 },
                OR: [
                    { status: { in: ['PENDING', 'RETRYING'] } },
                    { status: 'SENDING', lockedUntil: { lt: new Date() } },
                ],
            },
            data: {
                status: 'SENDING',
                attempts: { increment: 1 },
                lockedUntil: new Date(Date.now() + 60_000),
            },
        });
        if (!claimed.count) return null;
        const row = await this.db.notificationDelivery.findUniqueOrThrow({
            where: { id },
            include: {
                user: {
                    include: {
                        platformAccess: true,
                        memberships: {
                            where: { isActive: true, company: { isActive: true } },
                            select: { companyId: true },
                        },
                    },
                },
                company: { select: { isActive: true, name: true } },
                party: { select: { name: true, email: true, phone: true } },
                titleRecord: {
                    select: {
                        status: true,
                        expirationDate: true,
                        description: true,
                        amount: true,
                        party: { select: { name: true, socialReason: true } },
                        charge: { select: { publicToken: true, status: true } },
                    },
                },
                rule: { select: { isActive: true, templateId: true } },
                invitation: {
                    include: {
                        company: { select: { name: true } },
                        invitedBy: {
                            include: {
                                platformAccess: true,
                                memberships: {
                                    where: { isActive: true, role: 'OWNER' },
                                    select: { companyId: true },
                                },
                            },
                        },
                    },
                },
            },
        });
        const charge = row.titleRecord?.charge ?? null;
        return {
            ...row,
            amount: row.amount === null ? null : Number(row.amount),
            chargeToken:
                charge && (charge.status === 'PENDING' || charge.status === 'OVERDUE')
                    ? charge.publicToken
                    : null,
            titleRecord: row.titleRecord
                ? {
                      status: row.titleRecord.status,
                      expirationDate: row.titleRecord.expirationDate,
                      description: row.titleRecord.description,
                      amount: Number(row.titleRecord.amount),
                      partyName: row.titleRecord.party?.name ?? null,
                      partySocialReason: row.titleRecord.party?.socialReason ?? null,
                  }
                : null,
        };
    }
    async consent(partyId: string, channel: 'EMAIL' | 'WHATSAPP') {
        const row = await this.db.partyConsent.findUnique({
            where: { partyId_channel: { partyId, channel } },
            select: { status: true },
        });
        return row?.status ?? null;
    }
    async preference(userId: string, type: NotificationType) {
        return (
            (await this.db.notificationPreference.findUnique({
                where: { userId_type: { userId, type } },
            })) ?? defaultNotificationPreference(type)
        );
    }
    async finish(row: MessageDelivery, status: MessageDeliveryStatus, failureReason?: string) {
        await this.db.$transaction(async tx => {
            const result = await tx.notificationDelivery.updateMany({
                where: { id: row.id, status: 'SENDING', attempts: row.attempts },
                data: {
                    status,
                    failureReason: failureReason?.slice(0, 300) ?? null,
                    lockedUntil: null,
                    availableAt: new Date(Date.now() + 60_000 * 2 ** (row.attempts - 1)),
                },
            });
            if (!result.count) return;
            if (row.invitationId)
                await tx.companyInvitation.updateMany({
                    where: { id: row.invitationId, lastSentAt: row.invitationSentAt! },
                    data: {
                        deliveryStatus: await aggregateInvitationDelivery(
                            tx,
                            row.invitationId,
                            row.invitationSentAt!,
                        ),
                    },
                });
        });
    }
}
