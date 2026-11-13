import { Module } from '@nestjs/common';
import { ReminderRulesService } from '@/application/reminders/reminder-rules.service.js';
import { ReminderRulesController } from './reminder-rules.controller.js';

@Module({
    controllers: [ReminderRulesController],
    providers: [ReminderRulesService],
})
export class RemindersModule {}
