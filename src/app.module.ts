import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { ConsentModule } from '@/presentation/consent/consent.module.js';
import { RemindersModule } from '@/presentation/reminders/reminders.module.js';
import { NotificationsModule } from '@/presentation/notifications/notifications.module.js';
import { InvitationsModule } from '@/presentation/invitations/invitations.module.js';
import { MessagingModule } from '@/infrastructure/messaging/messaging.module.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { parseEnv } from '@/config/parse-env.js';
import { AccessTokenGuard } from '@/infrastructure/auth/access-token.guard.js';
import { KontalAccessGuard } from '@/infrastructure/auth/kontal-access.guard.js';
import { TenantAccessModule } from '@/infrastructure/auth/tenant-access.module.js';
import { ErrorLogModule } from '@/infrastructure/logging/error-log.module.js';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module.js';
import { PrismaModule } from '@/infrastructure/persistence/prisma.module.js';
import { TimeModule } from '@/infrastructure/time/time.module.js';
import { AuthModule } from '@/presentation/auth/auth.module.js';
import { BillingModule } from '@/presentation/billing/billing.module.js';
import { CompaniesModule } from '@/presentation/companies/companies.module.js';
import { SubscriptionsModule } from '@/presentation/subscriptions/subscriptions.module.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';
import { HealthModule } from '@/presentation/health/health.module.js';
import { ProvisioningModule } from '@/presentation/provisioning/provisioning.module.js';
import { ReportsModule } from '@/presentation/reports/reports.module.js';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true, validate: config => parseEnv(config) }),
        PrismaModule,
        PersistenceModule,
        TimeModule,
        ErrorLogModule,
        TenantAccessModule,
        AuthModule,
        InvitationsModule,
        WhatsAppModule,
        NotificationsModule,
        RemindersModule,
        ConsentModule,
        AsaasModule,
        MessagingModule,
        CompaniesModule,
        SubscriptionsModule,
        BillingModule,
        LedgerModule,
        ReportsModule,
        ProvisioningModule,
        HealthModule,
    ],
    providers: [
        { provide: APP_GUARD, useClass: AccessTokenGuard },
        { provide: APP_GUARD, useClass: KontalAccessGuard },
    ],
})
export class AppModule {}
