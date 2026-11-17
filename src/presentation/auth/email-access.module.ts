import { Module } from '@nestjs/common';
import { EmailAccessService } from '@/application/auth/email-access.service.js';
import { IDENTITY_TOOLKIT } from '@/domain/auth/identity-toolkit.port.js';
import { FirebaseAccountsAdapter } from '@/infrastructure/auth/firebase-accounts.adapter.js';
import { IdentityToolkitClient } from '@/infrastructure/auth/identity-toolkit.client.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import { EmailAccessController } from './email-access.controller.js';

@Module({
    controllers: [EmailAccessController],
    providers: [
        EmailAccessService,
        { provide: FIREBASE_ACCOUNTS, useClass: FirebaseAccountsAdapter },
        { provide: IDENTITY_TOOLKIT, useClass: IdentityToolkitClient },
    ],
    exports: [EmailAccessService],
})
export class EmailAccessModule {}
