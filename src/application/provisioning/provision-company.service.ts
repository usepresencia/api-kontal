import { Inject, Injectable, Optional } from '@nestjs/common';
import type { IClock } from '@/domain/clock.js';
import type { KontalPlan } from '@/domain/subscriptions/subscription.js';
import { SystemClock } from '@/infrastructure/time/system-clock.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';
import { type ProvisionCompanyServices, provisionCompany } from '@/scripts/provision-company.js';
import { TECH_COMPANY_PLAN } from '@/scripts/templates/tech-company.plan.js';
import { provisionalCompany } from './provisional-company.js';

export const PROVISION_COMPANY_SERVICES = Symbol('ProvisionCompanyServices');

interface ProvisionPlatformCompanyInput {
    /** Chave de idempotência do cadastro (o tenant do Presencia): repetir não duplica nada. */
    eventId: string;
    name: string;
    cnpj: string;
    plan: KontalPlan;
    ownerEmail: string;
    ownerName?: string;
    phone?: string;
}

export interface ProvisionPlatformCompanyResult {
    companyId: string;
    companyStatus: 'created' | 'existing';
    /** Falso quando o acesso do dono já tinha sido dado por este mesmo cadastro. */
    ownerGranted: boolean;
}

/** Cria a empresa de um cliente cadastrado no console do Presencia, com o dono como `OWNER`. */
@Injectable()
export class ProvisionCompanyService {
    private readonly clock: IClock;

    constructor(
        @Inject(PROVISION_COMPANY_SERVICES) private readonly services: ProvisionCompanyServices,
        @Optional() @Inject(CLOCK) clock?: IClock,
    ) {
        this.clock = clock ?? new SystemClock();
    }

    /**
     * Cria a empresa pelo CNPJ (ou reaproveita a existente), aplica o plano de contas e dá o acesso.
     * @throws DomainError se o CNPJ ou algum dado da empresa for inválido
     */
    async execute(input: ProvisionPlatformCompanyInput): Promise<ProvisionPlatformCompanyResult> {
        const ownerEmail = input.ownerEmail.trim().toLowerCase();
        const report = await provisionCompany(this.services, {
            company: provisionalCompany({ ...input, ownerEmail }, this.clock.today()),
            plan: input.plan,
            template: TECH_COMPANY_PLAN,
            owners: [ownerEmail],
            ownerName: input.ownerName,
            eventPrefix: input.eventId,
            apply: true,
        });
        return {
            companyId: report.company.id!,
            companyStatus: report.company.status === 'created' ? 'created' : 'existing',
            ownerGranted: report.owners[0]?.status === 'granted',
        };
    }
}
