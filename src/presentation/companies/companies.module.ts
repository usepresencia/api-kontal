import { Module } from '@nestjs/common';
import { CreateCompanyService } from '@/application/companies/create-company.service.js';
import { WORKSPACE_REGISTRY } from '@/domain/workspaces/workspace-registry.interface.js';
import { FirestoreWorkspaceRegistry } from '@/infrastructure/workspaces/firestore-workspace.registry.js';
import { UploadCompanyLogoService } from '@/application/companies/upload-company-logo.service.js';
import { DeactivateCompanyService } from '@/application/companies/deactivate-company.service.js';
import { GetCurrentCompanyService } from '@/application/companies/get-current-company.service.js';
import { ListCompaniesService } from '@/application/companies/list-companies.service.js';
import { RemoveCompanyLogoService } from '@/application/companies/remove-company-logo.service.js';
import { SaveCompanyLogoService } from '@/application/companies/save-company-logo.service.js';
import { UpdateCurrentCompanyService } from '@/application/companies/update-current-company.service.js';
import { MediaModule } from '@/infrastructure/media/media.module.js';
import { CompanyController } from '@/presentation/companies/company.controller.js';
import { CompanyLogoController } from '@/presentation/companies/company-logo.controller.js';
import { PlatformCompaniesController } from '@/presentation/companies/platform-companies.controller.js';

@Module({
    imports: [MediaModule],
    controllers: [PlatformCompaniesController, CompanyController, CompanyLogoController],
    providers: [
        CreateCompanyService,
        { provide: WORKSPACE_REGISTRY, useClass: FirestoreWorkspaceRegistry },
        ListCompaniesService,
        DeactivateCompanyService,
        GetCurrentCompanyService,
        UpdateCurrentCompanyService,
        UploadCompanyLogoService,
        SaveCompanyLogoService,
        RemoveCompanyLogoService,
    ],
})
export class CompaniesModule {}
