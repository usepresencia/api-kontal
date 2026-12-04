import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
    type CompanyData,
    CompanyProfileEntity,
} from '@/domain/entities/company-profile.entity.js';
import type { ICompanyProfileRepository } from '@/domain/repositories/company-profile.repository.interface.js';
import type { KontalPlan } from '@/domain/subscriptions/subscription.js';
import {
    type IWorkspaceRegistry,
    WORKSPACE_REGISTRY,
} from '@/domain/workspaces/workspace-registry.interface.js';
import { COMPANY_PROFILE_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

@Injectable()
export class CreateCompanyService {
    constructor(
        @Inject(COMPANY_PROFILE_REPOSITORY) private readonly companies: ICompanyProfileRepository,
        @Inject(WORKSPACE_REGISTRY) private readonly workspaces: IWorkspaceRegistry,
    ) {}

    /** Cria e persiste uma empresa nova com o endereço e registra o workspace dela no plano. */
    async execute(data: CompanyData, plan: KontalPlan): Promise<CompanyProfileEntity> {
        const profile = CompanyProfileEntity.create({ id: randomUUID(), ...data });
        await this.workspaces.register({ id: profile.id, name: data.name, plan });
        await this.companies.create(profile);
        return profile;
    }
}
