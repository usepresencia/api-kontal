import { Module } from '@nestjs/common';
import { InvitationLifecycleService } from '@/application/invitations/invitation-lifecycle.service.js';
import { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import { InvitationsService } from '@/application/invitations/invitations.service.js';
import { EmailModule } from '@/infrastructure/notifications/email.module.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { CompanyInvitationsController, MyInvitationsController } from './invitations.controller.js';
@Module({
    imports: [EmailModule, WhatsAppModule],
    controllers: [CompanyInvitationsController, MyInvitationsController],
    providers: [InvitationsService, InvitationLifecycleService, InvitationDeliveryService],
    exports: [InvitationDeliveryService],
})
export class InvitationsModule {}
