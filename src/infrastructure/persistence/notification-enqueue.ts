import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { NotificationInput } from '@/domain/notifications/notification.repository.interface.js';
import { defaultNotificationPreference } from '@/domain/notifications/notification-preference.interface.js';

export async function enqueueNotification(
    tx: Prisma.TransactionClient,
    input: NotificationInput,
): Promise<void> {
    const preference =
        (await tx.notificationPreference.findUnique({
            where: { userId_type: { userId: input.userId, type: input.type } },
        })) ?? defaultNotificationPreference(input.type);
    const eventId = randomUUID();
    if (preference.inApp) await tx.notification.create({ data: { ...input, id: eventId } });
    if (input.type === 'INVITATION_RECEIVED') return;
    for (const channel of ['EMAIL', 'WHATSAPP'] as const) {
        if (channel === 'EMAIL' ? !preference.email : !preference.whatsapp) continue;
        await tx.notificationDelivery.create({ data: { ...input, eventId, channel } });
    }
}
