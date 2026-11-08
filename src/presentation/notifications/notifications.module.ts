import { Module } from '@nestjs/common';
import { NotificationsService } from '@/application/notifications/notifications.service.js';
import { NotificationsController } from './notifications.controller.js';
@Module({ controllers: [NotificationsController], providers: [NotificationsService] })
export class NotificationsModule {}
