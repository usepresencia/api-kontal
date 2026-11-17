import { Module } from '@nestjs/common';
import { EmailAccessModule } from '@/presentation/auth/email-access.module.js';
import { EmailModule } from '@/infrastructure/notifications/email.module.js';
import { InvitationsModule } from '@/presentation/invitations/invitations.module.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { ConsentModule } from '@/presentation/consent/consent.module.js';
import { AsaasSettlementModule } from '@/presentation/asaas/asaas-settlement.module.js';
import { BullMessageQueue } from './bull-message-queue.js';
@Module({
    imports: [
        EmailModule,
        EmailAccessModule,
        InvitationsModule,
        WhatsAppModule,
        ConsentModule,
        AsaasSettlementModule,
    ],
    providers: [MessageDeliveryService, ReminderSchedulerService, BullMessageQueue],
    exports: [MessageDeliveryService],
})
export class MessagingModule {}
