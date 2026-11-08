import { Inject, Injectable } from '@nestjs/common';
import { requireCompany } from '@/application/companies/require-company.js';
import type { ICompanyLogoStorage } from '@/domain/companies/company-logo-storage.port.js';
import type { ICompanyProfileRepository } from '@/domain/repositories/company-profile.repository.interface.js';
import { LOGO_STORAGE } from '@/infrastructure/media/media.tokens.js';
import { COMPANY_PROFILE_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

@Injectable()
export class RemoveCompanyLogoService {
    constructor(
        @Inject(COMPANY_PROFILE_REPOSITORY) private readonly companies: ICompanyProfileRepository,
        @Inject(LOGO_STORAGE) private readonly storage: ICompanyLogoStorage,
    ) {}

    async execute(companyId: string): Promise<void> {
        const company = await requireCompany(this.companies, companyId);
        if (!company.logoUrl) return;
        await this.storage.remove(companyId);
        await this.companies.update(company.withLogo(null));
    }
}
