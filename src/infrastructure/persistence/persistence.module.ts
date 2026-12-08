import { PENDING_SETTLEMENT_REPOSITORY } from '@/domain/asaas/pending-settlement.repository.interface.js';
import { PendingSettlementPrismaRepository } from '@/infrastructure/persistence/pending-settlement.prisma.repository.js';
import { MOVEMENT_MATCH_REPOSITORY } from '@/domain/banking/movement-match.repository.interface.js';
import { MovementMatchPrismaRepository } from '@/infrastructure/persistence/movement-match.prisma.repository.js';
import { BANK_MOVEMENT_REPOSITORY } from '@/domain/banking/bank-movement.repository.interface.js';
import { BankMovementPrismaRepository } from '@/infrastructure/persistence/bank-movement.prisma.repository.js';
import { ASAAS_WEBHOOK_EVENT_REPOSITORY } from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import { AsaasWebhookEventPrismaRepository } from '@/infrastructure/persistence/asaas-webhook-event.prisma.repository.js';
import { TITLE_CHARGE_REPOSITORY } from '@/domain/asaas/title-charge.repository.interface.js';
import { TitleChargePrismaRepository } from '@/infrastructure/persistence/title-charge.prisma.repository.js';
import { ASAAS_INTEGRATION_REPOSITORY } from '@/domain/asaas/asaas-integration.repository.interface.js';
import { AsaasIntegrationPrismaRepository } from '@/infrastructure/persistence/asaas-integration.prisma.repository.js';
import { MEMBER_CONSENT_REPOSITORY } from '@/domain/consent/member-consent.repository.interface.js';
import { PARTY_CONSENT_REPOSITORY } from '@/domain/consent/party-consent.repository.interface.js';
import { MemberConsentPrismaRepository } from './member-consent.prisma.repository.js';
import { PartyConsentPrismaRepository } from './party-consent.prisma.repository.js';
import { EVENT_RULE_REPOSITORY } from '@/domain/reminders/event-rule.repository.interface.js';
import { EventRulePrismaRepository } from './event-rule.prisma.repository.js';
import { REMINDER_RULE_REPOSITORY } from '@/domain/reminders/reminder-rule.repository.interface.js';
import { REMINDER_SCHEDULE_REPOSITORY } from '@/domain/reminders/reminder-schedule.repository.interface.js';
import { ReminderSchedulePrismaRepository } from './reminder-schedule.prisma.repository.js';
import { REMINDER_DELIVERY_READ_REPOSITORY } from '@/domain/reminders/reminder-delivery.read-repository.interface.js';
import { ReminderDeliveryReadPrismaRepository } from './reminder-delivery.read.prisma.repository.js';
import { ReminderRulePrismaRepository } from './reminder-rule.prisma.repository.js';
import { MESSAGE_DELIVERY_REPOSITORY } from '@/domain/notifications/message-delivery.repository.interface.js';
import { MessageDeliveryPrismaRepository } from './message-delivery.prisma.repository.js';
import { NOTIFICATION_PREFERENCES } from '@/domain/notifications/notification-preference.interface.js';
import { NotificationPreferencesPrismaRepository } from './notification-preferences.prisma.repository.js';
import { INVITATION_UNIT_OF_WORK } from '@/domain/invitations/invitation-unit-of-work.interface.js';
import { InvitationPrismaUnitOfWork } from '@/infrastructure/persistence/invitation.prisma.unit-of-work.js';
import { INVITATION_REPOSITORY } from '@/domain/invitations/invitation.repository.interface.js';
import { NOTIFICATION_REPOSITORY } from '@/domain/notifications/notification.repository.interface.js';
import { InvitationPrismaRepository } from '@/infrastructure/persistence/invitation.prisma.repository.js';
import { NotificationPrismaRepository } from '@/infrastructure/persistence/notification.prisma.repository.js';
import { Global, Module } from '@nestjs/common';
import { PeriodClosingReadPrismaRepository } from '@/infrastructure/persistence/period-closing-read.prisma.repository.js';
import { CashFlowPrismaRepository } from '@/infrastructure/persistence/cash-flow.prisma.repository.js';
import { AccountLedgerPrismaRepository } from '@/infrastructure/persistence/account-ledger.prisma.repository.js';
import { DailyJournalPrismaRepository } from '@/infrastructure/persistence/daily-journal.prisma.repository.js';
import { JournalReadPrismaRepository } from '@/infrastructure/persistence/journal-read.prisma.repository.js';
import { LedgerTotalsPrismaRepository } from '@/infrastructure/persistence/ledger-totals.prisma.repository.js';
import { ReportAccountPrismaRepository } from '@/infrastructure/persistence/report-account.prisma.repository.js';
import { BillingAccountPrismaRepository } from '@/infrastructure/persistence/billing-account.prisma.repository.js';
import { BillingPlanPrismaRepository } from '@/infrastructure/persistence/billing-plan.prisma.repository.js';
import { CompanyProfilePrismaRepository } from '@/infrastructure/persistence/company-profile.prisma.repository.js';
import { CompanyPrismaRepository } from '@/infrastructure/persistence/company.prisma.repository.js';
import { EntryReadPrismaRepository } from '@/infrastructure/persistence/entry-read.prisma.repository.js';
import { LedgerPrismaUnitOfWork } from '@/infrastructure/persistence/ledger/ledger.prisma.unit-of-work.js';
import { ProvisioningPrismaRepository } from '@/infrastructure/persistence/provisioning.prisma.repository.js';
import { MembershipPrismaRepository } from '@/infrastructure/persistence/membership.prisma.repository.js';
import {
    BILLING_ACCOUNT_REPOSITORY,
    BILLING_PLAN_REPOSITORY,
    COMPANY_PROFILE_REPOSITORY,
    COMPANY_REPOSITORY,
    ENTRY_READ_REPOSITORY,
    LEDGER_UNIT_OF_WORK,
    MEMBERSHIP_REPOSITORY,
    PLATFORM_ACCESS_REPOSITORY,
    PROVISIONING_REPOSITORY,
    PARTY_REPOSITORY,
    PRESET_REPOSITORY,
    SERIES_READ_REPOSITORY,
    TITLE_READ_REPOSITORY,
    USER_REPOSITORY,
    REPORT_ACCOUNT_REPOSITORY,
    LEDGER_TOTALS_REPOSITORY,
    JOURNAL_READ_REPOSITORY,
    DAILY_JOURNAL_REPOSITORY,
    ACCOUNT_LEDGER_REPOSITORY,
    CASH_FLOW_REPOSITORY,
    PERIOD_CLOSING_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { PartyPrismaRepository } from '@/infrastructure/persistence/party.prisma.repository.js';
import { PresetPrismaRepository } from '@/infrastructure/persistence/preset.prisma.repository.js';
import { SeriesReadPrismaRepository } from '@/infrastructure/persistence/series-read.prisma.repository.js';
import { TitleReadPrismaRepository } from '@/infrastructure/persistence/title-read.prisma.repository.js';
import { PlatformAccessPrismaRepository } from '@/infrastructure/persistence/platform-access.prisma.repository.js';
import { UserPrismaRepository } from '@/infrastructure/persistence/user.prisma.repository.js';

@Global()
@Module({
    providers: [
        { provide: PENDING_SETTLEMENT_REPOSITORY, useClass: PendingSettlementPrismaRepository },
        { provide: ASAAS_WEBHOOK_EVENT_REPOSITORY, useClass: AsaasWebhookEventPrismaRepository },
        { provide: BANK_MOVEMENT_REPOSITORY, useClass: BankMovementPrismaRepository },
        { provide: MOVEMENT_MATCH_REPOSITORY, useClass: MovementMatchPrismaRepository },
        { provide: TITLE_CHARGE_REPOSITORY, useClass: TitleChargePrismaRepository },
        { provide: ASAAS_INTEGRATION_REPOSITORY, useClass: AsaasIntegrationPrismaRepository },
        { provide: MESSAGE_DELIVERY_REPOSITORY, useClass: MessageDeliveryPrismaRepository },
        { provide: PARTY_CONSENT_REPOSITORY, useClass: PartyConsentPrismaRepository },
        { provide: MEMBER_CONSENT_REPOSITORY, useClass: MemberConsentPrismaRepository },
        { provide: EVENT_RULE_REPOSITORY, useClass: EventRulePrismaRepository },
        { provide: REMINDER_RULE_REPOSITORY, useClass: ReminderRulePrismaRepository },
        {
            provide: REMINDER_DELIVERY_READ_REPOSITORY,
            useClass: ReminderDeliveryReadPrismaRepository,
        },
        { provide: REMINDER_SCHEDULE_REPOSITORY, useClass: ReminderSchedulePrismaRepository },
        { provide: NOTIFICATION_PREFERENCES, useClass: NotificationPreferencesPrismaRepository },
        { provide: INVITATION_UNIT_OF_WORK, useClass: InvitationPrismaUnitOfWork },
        { provide: INVITATION_REPOSITORY, useClass: InvitationPrismaRepository },
        { provide: NOTIFICATION_REPOSITORY, useClass: NotificationPrismaRepository },
        { provide: USER_REPOSITORY, useClass: UserPrismaRepository },
        { provide: COMPANY_REPOSITORY, useClass: CompanyPrismaRepository },
        { provide: COMPANY_PROFILE_REPOSITORY, useClass: CompanyProfilePrismaRepository },
        { provide: BILLING_PLAN_REPOSITORY, useClass: BillingPlanPrismaRepository },
        { provide: BILLING_ACCOUNT_REPOSITORY, useClass: BillingAccountPrismaRepository },
        { provide: PRESET_REPOSITORY, useClass: PresetPrismaRepository },
        { provide: PARTY_REPOSITORY, useClass: PartyPrismaRepository },
        { provide: LEDGER_UNIT_OF_WORK, useClass: LedgerPrismaUnitOfWork },
        { provide: TITLE_READ_REPOSITORY, useClass: TitleReadPrismaRepository },
        { provide: ENTRY_READ_REPOSITORY, useClass: EntryReadPrismaRepository },
        { provide: SERIES_READ_REPOSITORY, useClass: SeriesReadPrismaRepository },
        { provide: MEMBERSHIP_REPOSITORY, useClass: MembershipPrismaRepository },
        { provide: PROVISIONING_REPOSITORY, useClass: ProvisioningPrismaRepository },
        { provide: PLATFORM_ACCESS_REPOSITORY, useClass: PlatformAccessPrismaRepository },
        { provide: REPORT_ACCOUNT_REPOSITORY, useClass: ReportAccountPrismaRepository },
        { provide: LEDGER_TOTALS_REPOSITORY, useClass: LedgerTotalsPrismaRepository },
        { provide: JOURNAL_READ_REPOSITORY, useClass: JournalReadPrismaRepository },
        { provide: DAILY_JOURNAL_REPOSITORY, useClass: DailyJournalPrismaRepository },
        { provide: ACCOUNT_LEDGER_REPOSITORY, useClass: AccountLedgerPrismaRepository },
        { provide: CASH_FLOW_REPOSITORY, useClass: CashFlowPrismaRepository },
        { provide: PERIOD_CLOSING_READ_REPOSITORY, useClass: PeriodClosingReadPrismaRepository },
    ],
    exports: [
        PENDING_SETTLEMENT_REPOSITORY,
        ASAAS_WEBHOOK_EVENT_REPOSITORY,
        BANK_MOVEMENT_REPOSITORY,
        MOVEMENT_MATCH_REPOSITORY,
        TITLE_CHARGE_REPOSITORY,
        ASAAS_INTEGRATION_REPOSITORY,
        MESSAGE_DELIVERY_REPOSITORY,
        PARTY_CONSENT_REPOSITORY,
        MEMBER_CONSENT_REPOSITORY,
        EVENT_RULE_REPOSITORY,
        REMINDER_RULE_REPOSITORY,
        REMINDER_DELIVERY_READ_REPOSITORY,
        REMINDER_SCHEDULE_REPOSITORY,
        NOTIFICATION_PREFERENCES,
        INVITATION_UNIT_OF_WORK,
        INVITATION_REPOSITORY,
        NOTIFICATION_REPOSITORY,
        USER_REPOSITORY,
        COMPANY_REPOSITORY,
        COMPANY_PROFILE_REPOSITORY,
        BILLING_PLAN_REPOSITORY,
        BILLING_ACCOUNT_REPOSITORY,
        PRESET_REPOSITORY,
        PARTY_REPOSITORY,
        LEDGER_UNIT_OF_WORK,
        TITLE_READ_REPOSITORY,
        ENTRY_READ_REPOSITORY,
        SERIES_READ_REPOSITORY,
        MEMBERSHIP_REPOSITORY,
        PLATFORM_ACCESS_REPOSITORY,
        PROVISIONING_REPOSITORY,
        REPORT_ACCOUNT_REPOSITORY,
        LEDGER_TOTALS_REPOSITORY,
        JOURNAL_READ_REPOSITORY,
        DAILY_JOURNAL_REPOSITORY,
        ACCOUNT_LEDGER_REPOSITORY,
        CASH_FLOW_REPOSITORY,
        PERIOD_CLOSING_READ_REPOSITORY,
    ],
})
export class PersistenceModule {}
