import { Module } from '@nestjs/common';
import { ReminderRulesService } from '@/application/reminders/reminder-rules.service.js';
import { ListReminderDeliveriesService } from '@/application/reminders/list-reminder-deliveries.service.js';
import { ReminderDeliveriesController } from './reminder-deliveries.controller.js';
import { ReminderRulesController } from './reminder-rules.controller.js';

@Module({
    controllers: [ReminderRulesController, ReminderDeliveriesController],
    providers: [ReminderRulesService, ListReminderDeliveriesService],
})
export class RemindersModule {}
