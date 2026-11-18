import { Module } from '@nestjs/common';
import { EmailAccessModule } from '@/presentation/auth/email-access.module.js';
import { EmailModule } from '@/infrastructure/notifications/email.module.js';
import { InvitationsModule } from '@/presentation/invitations/invitations.module.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { ConsentMessageSender } from '@/application/notifications/consent-message.sender.js';
import { InvitationMessageSender } from '@/application/notifications/invitation-message.sender.js';
import { MemberMessageSender } from '@/application/notifications/member-message.sender.js';
import { PartyMessageSender } from '@/application/notifications/party-message.sender.js';
import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { ConsentModule } from '@/presentation/consent/consent.module.js';
import { AsaasSettlementModule } from '@/presentation/asaas/asaas-settlement.module.js';
import { BullMessageQueue } from './bull-message-queue.js';
import { MessageJobHandler } from './message-job.handler.js';
import { OutboxDispatcher } from './outbox-dispatcher.js';
@Module({
    imports: [
        EmailModule,
        EmailAccessModule,
        InvitationsModule,
        WhatsAppModule,
        ConsentModule,
        AsaasSettlementModule,
    ],
    providers: [
        MessageDeliveryService,
        InvitationMessageSender,
        ConsentMessageSender,
        PartyMessageSender,
        MemberMessageSender,
        ReminderSchedulerService,
        MessageJobHandler,
        OutboxDispatcher,
        BullMessageQueue,
    ],
    exports: [MessageDeliveryService],
})
export class MessagingModule {}
