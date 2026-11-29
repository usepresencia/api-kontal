import type { PageRequest } from '@/domain/pagination.js';
import type { NotificationFilter } from '@/domain/notifications/notification.repository.interface.js';
import { Inject, Injectable } from '@nestjs/common';
import {
    NOTIFICATION_REPOSITORY,
    type INotificationRepository,
} from '@/domain/notifications/notification.repository.interface.js';

@Injectable()
export class NotificationsService {
    constructor(
        @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: INotificationRepository,
    ) {}
    list(userId: string, companyId: string, page: PageRequest, filter: NotificationFilter) {
        return this.notifications.list(userId, companyId, page, filter);
    }
    markAllRead(userId: string, companyId: string) {
        return this.notifications.markAllRead(userId, companyId);
    }
    markRead(userId: string, companyId: string, id: string) {
        return this.notifications.markRead(userId, companyId, id);
    }
}
