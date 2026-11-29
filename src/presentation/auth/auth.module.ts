import { AccountPasswordService } from '@/application/auth/account-password.service.js';
import { FirebaseAccountsAdapter } from '@/infrastructure/auth/firebase-accounts.adapter.js';
import { IDENTITY_TOOLKIT } from '@/domain/auth/identity-toolkit.port.js';
import { IdentityToolkitClient } from '@/infrastructure/auth/identity-toolkit.client.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { AccessibleCompaniesService } from '@/application/auth/accessible-companies.service.js';
import { SessionService } from '@/application/auth/session.service.js';
import { UpdateProfileService } from '@/application/auth/update-profile.service.js';
import { FirebaseAuthStrategy } from '@/infrastructure/auth/firebase-auth.strategy.js';
import { FirebaseInitService } from '@/infrastructure/auth/firebase-init.service.js';
import { FirebaseTokenVerifier } from '@/infrastructure/auth/firebase-token.verifier.js';
import { MembershipReconciler } from '@/infrastructure/auth/membership.reconciler.js';
import { PlatformRoleResolver } from '@/infrastructure/auth/platform-role.resolver.js';
import { SessionUserAssembler } from '@/infrastructure/auth/session-user.assembler.js';
import { UserProvisioner } from '@/infrastructure/auth/user-provisioner.js';
import { AuthController } from '@/presentation/auth/auth.controller.js';
import { ConsentModule } from '@/presentation/consent/consent.module.js';

@Module({
    imports: [PassportModule.register({ defaultStrategy: 'firebase' }), ConsentModule],
    controllers: [AuthController],
    exports: [SessionUserAssembler],
    providers: [
        SessionService,
        AccountPasswordService,
        { provide: FIREBASE_ACCOUNTS, useClass: FirebaseAccountsAdapter },
        { provide: IDENTITY_TOOLKIT, useClass: IdentityToolkitClient },
        UpdateProfileService,
        AccessibleCompaniesService,
        FirebaseInitService,
        FirebaseTokenVerifier,
        UserProvisioner,
        PlatformRoleResolver,
        SessionUserAssembler,
        MembershipReconciler,
        FirebaseAuthStrategy,
    ],
})
export class AuthModule {}
