import { Module } from '@nestjs/common';
import { ReminderRulesService } from '@/application/reminders/reminder-rules.service.js';
import { ListReminderDeliveriesService } from '@/application/reminders/list-reminder-deliveries.service.js';
import { ReminderDeliveriesController } from './reminder-deliveries.controller.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { MovementNotifierService } from '@/application/reminders/movement-notifier.service.js';
import { EventRulesService } from '@/application/reminders/event-rules.service.js';
import { EventRulesController } from './event-rules.controller.js';
import { ReminderRulesController } from './reminder-rules.controller.js';

@Module({
    imports: [WhatsAppModule],
    controllers: [ReminderRulesController, ReminderDeliveriesController, EventRulesController],
    providers: [
        ReminderRulesService,
        ListReminderDeliveriesService,
        EventRulesService,
        MovementNotifierService,
    ],
    exports: [MovementNotifierService],
})
export class RemindersModule {}
