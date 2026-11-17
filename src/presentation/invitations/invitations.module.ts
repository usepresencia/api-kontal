import { InvitationClaimService } from '@/application/invitations/invitation-claim.service.js';
import { IDENTITY_TOOLKIT } from '@/domain/auth/identity-toolkit.port.js';
import { FirebaseAccountsAdapter } from '@/infrastructure/auth/firebase-accounts.adapter.js';
import { IdentityToolkitClient } from '@/infrastructure/auth/identity-toolkit.client.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import { PublicInvitationsController } from './public-invitations.controller.js';
import { CREDENTIAL_CIPHER } from '@/domain/whatsapp/credential-cipher.port.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';
import { Module } from '@nestjs/common';
import { InvitationLifecycleService } from '@/application/invitations/invitation-lifecycle.service.js';
import { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import { InvitationsService } from '@/application/invitations/invitations.service.js';
import { EmailModule } from '@/infrastructure/notifications/email.module.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { CompanyInvitationsController, MyInvitationsController } from './invitations.controller.js';
@Module({
    imports: [EmailModule, WhatsAppModule],
    controllers: [
        CompanyInvitationsController,
        MyInvitationsController,
        PublicInvitationsController,
    ],
    providers: [
        InvitationsService,
        InvitationClaimService,
        { provide: FIREBASE_ACCOUNTS, useClass: FirebaseAccountsAdapter },
        { provide: IDENTITY_TOOLKIT, useClass: IdentityToolkitClient },
        InvitationLifecycleService,
        InvitationDeliveryService,
        { provide: CREDENTIAL_CIPHER, useClass: CredentialCipher },
    ],
    exports: [InvitationDeliveryService],
})
export class InvitationsModule {}
