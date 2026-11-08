import { InvitationLifecycleService } from '@/application/invitations/invitation-lifecycle.service.js';
import { Module } from '@nestjs/common';
import { InvitationsService } from '@/application/invitations/invitations.service.js';
import { EMAIL_TRANSPORT } from '@/domain/email/email-transport.interface.js';
import { MailtrapEmailTransport } from '@/infrastructure/notifications/mailtrap-email.transport.js';
import {
    CompanyInvitationsController,
    MyInvitationsController,
} from '@/presentation/invitations/invitations.controller.js';

@Module({
    controllers: [CompanyInvitationsController, MyInvitationsController],
    providers: [
        InvitationsService,
        InvitationLifecycleService,
        { provide: EMAIL_TRANSPORT, useClass: MailtrapEmailTransport },
    ],
})
export class InvitationsModule {}
