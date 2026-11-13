import { Inject, Injectable } from '@nestjs/common';
import {
    NOTIFICATION_PREFERENCES,
    type INotificationPreferences,
    type NotificationPreference,
} from '@/domain/notifications/notification-preference.interface.js';
@Injectable()
export class NotificationPreferencesService {
    constructor(
        @Inject(NOTIFICATION_PREFERENCES) private readonly preferences: INotificationPreferences,
    ) {}
    list(userId: string) {
        return this.preferences.list(userId);
    }
    save(userId: string, preferences: NotificationPreference[]) {
        return this.preferences.save(userId, preferences);
    }
}
