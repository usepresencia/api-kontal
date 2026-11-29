import { Injectable } from '@nestjs/common';
import type {
    INotificationRepository,
    NotificationFilter,
    NotificationPage,
} from '@/domain/notifications/notification.repository.interface.js';
import { pageOffset, type PageRequest } from '@/domain/pagination.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class NotificationPrismaRepository implements INotificationRepository {
    constructor(private readonly db: PrismaService) {}
    async list(
        userId: string,
        companyId: string,
        page: PageRequest,
        filter: NotificationFilter,
    ): Promise<NotificationPage> {
        const where = { userId, companyId, ...(filter.unreadOnly ? { readAt: null } : {}) };
        const [items, total, unreadCount] = await this.db.$transaction([
            this.db.notification.findMany({
                where,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: pageOffset(page),
                take: page.pageSize,
                select: {
                    id: true,
                    title: true,
                    description: true,
                    type: true,
                    titleId: true,
                    createdAt: true,
                    readAt: true,
                },
            }),
            this.db.notification.count({ where }),
            this.db.notification.count({ where: { userId, companyId, readAt: null } }),
        ]);
        return { items, ...page, total, unreadCount };
    }
    async markAllRead(userId: string, companyId: string): Promise<void> {
        await this.db.notification.updateMany({
            where: { userId, companyId, readAt: null },
            data: { readAt: new Date() },
        });
    }
    async markRead(userId: string, companyId: string, id: string): Promise<void> {
        await this.db.notification.updateMany({
            where: { id, userId, companyId, readAt: null },
            data: { readAt: new Date() },
        });
    }
}
