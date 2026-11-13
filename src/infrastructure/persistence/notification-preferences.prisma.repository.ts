import { Injectable } from '@nestjs/common';
import type {
    INotificationPreferences,
    NotificationPreference,
} from '@/domain/notifications/notification-preference.interface.js';
import {
    defaultNotificationPreference,
    USER_PREFERENCE_TYPES,
} from '@/domain/notifications/notification-preference.interface.js';
import { NotificationType } from '@/domain/notifications/notification.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { PrismaService } from './prisma.service.js';
@Injectable()
export class NotificationPreferencesPrismaRepository implements INotificationPreferences {
    constructor(private readonly db: PrismaService) {}
    async list(userId: string) {
        const rows = await this.db.notificationPreference.findMany({ where: { userId } });
        return USER_PREFERENCE_TYPES.map(type => {
            const row = rows.find(r => r.type === type);
            return row
                ? { type: row.type, inApp: row.inApp, email: row.email, whatsapp: row.whatsapp }
                : defaultNotificationPreference(type);
        });
    }
    async save(userId: string, preferences: NotificationPreference[]) {
        const user = await this.db.user.findUniqueOrThrow({
            where: { id: userId },
            select: { phone: true },
        });
        if (preferences.some(p => p.whatsapp) && !normalizeWhatsAppPhone(user.phone))
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'Cadastre um telefone válido em Dados pessoais antes de autorizar WhatsApp.',
            );
        await this.db.$transaction(
            preferences.map(p =>
                this.db.notificationPreference.upsert({
                    where: { userId_type: { userId, type: p.type } },
                    create: { userId, ...p, whatsappConsentAt: p.whatsapp ? new Date() : null },
                    update: { ...p, whatsappConsentAt: p.whatsapp ? new Date() : null },
                }),
            ),
        );
    }
    async recipient(email: string, type: NotificationType, channel: 'EMAIL' | 'WHATSAPP') {
        const user = await this.db.user.findFirst({
            where: { email: { equals: email, mode: 'insensitive' } },
            select: { id: true, email: true, name: true, phone: true },
        });
        if (!user) return null;
        const row = await this.db.notificationPreference.findUnique({
            where: { userId_type: { userId: user.id, type } },
        });
        const preference = row ?? defaultNotificationPreference(type);
        if (!(channel === 'EMAIL' ? preference.email : preference.whatsapp))
            throw new DomainError(
                ErrorCode.NOTIFICATION_NOT_AUTHORIZED,
                'O destinatário não autorizou este canal para esse tipo de notificação.',
            );
        return user;
    }
}
