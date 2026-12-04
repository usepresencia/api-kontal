import { Module } from '@nestjs/common';
import { CreateBillingAccountService } from '@/application/billing/create-billing-account.service.js';
import { CreateBillingPlanService } from '@/application/billing/create-billing-plan.service.js';
import { ListBillingPlansService } from '@/application/billing/list-billing-plans.service.js';
import { CreateCompanyService } from '@/application/companies/create-company.service.js';
import { WORKSPACE_REGISTRY } from '@/domain/workspaces/workspace-registry.interface.js';
import { FirestoreWorkspaceRegistry } from '@/infrastructure/workspaces/firestore-workspace.registry.js';
import { ListCompaniesService } from '@/application/companies/list-companies.service.js';
import { CreatePresetService } from '@/application/ledger/presets/create-preset.service.js';
import {
    PROVISION_COMPANY_SERVICES,
    ProvisionCompanyService,
} from '@/application/provisioning/provision-company.service.js';
import { GrantKontalAccessService } from '@/application/provisioning/grant-kontal-access.service.js';
import { RevokeKontalAccessService } from '@/application/provisioning/revoke-kontal-access.service.js';
import { FirestoreMembers } from '@/infrastructure/workspaces/firestore-members.js';
import { FirebaseAccountsAdapter } from '@/infrastructure/auth/firebase-accounts.adapter.js';
import { ServiceKeyGuard } from '@/infrastructure/auth/service-key.guard.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import { ProvisioningController } from '@/presentation/provisioning/provisioning.controller.js';

@Module({
    controllers: [ProvisioningController],
    providers: [
        ProvisionCompanyService,
        CreateCompanyService,
        ListCompaniesService,
        ListBillingPlansService,
        CreateBillingPlanService,
        CreateBillingAccountService,
        CreatePresetService,
        {
            provide: PROVISION_COMPANY_SERVICES,
            inject: [
                CreateCompanyService,
                ListCompaniesService,
                ListBillingPlansService,
                CreateBillingPlanService,
                CreateBillingAccountService,
                CreatePresetService,
                GrantKontalAccessService,
            ],
            useFactory: (
                createCompany: CreateCompanyService,
                listCompanies: ListCompaniesService,
                listPlans: ListBillingPlansService,
                createPlan: CreateBillingPlanService,
                createAccount: CreateBillingAccountService,
                createPreset: CreatePresetService,
                grantAccess: GrantKontalAccessService,
            ) => ({
                createCompany,
                listCompanies,
                listPlans,
                createPlan,
                createAccount,
                createPreset,
                grantAccess,
            }),
        },
        GrantKontalAccessService,
        RevokeKontalAccessService,
        ServiceKeyGuard,
        { provide: FIREBASE_ACCOUNTS, useClass: FirebaseAccountsAdapter },
        { provide: WORKSPACE_REGISTRY, useClass: FirestoreWorkspaceRegistry },
        FirestoreMembers,
    ],
})
export class ProvisioningModule {}
