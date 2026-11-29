import { Inject, Injectable } from '@nestjs/common';
import type { AsaasCredentials } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { TitleEntity } from '@/domain/entities/title.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    BILLING_ACCOUNT_REPOSITORY,
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { notPossible } from './charge.errors.js';

/** Integração, credenciais e título já conferidos para emitir uma cobrança. */
export interface PreparedCharge {
    integration: AsaasIntegrationRecord;
    credentials: AsaasCredentials;
    title: TitleEntity;
}

/** Confere se o título pode gerar cobrança no Asaas da empresa. */
@Injectable()
export class ChargePreparer {
    constructor(
        private readonly integrations: AsaasIntegrationService,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
    ) {}

    /**
     * Devolve a integração, as credenciais e o título prontos para a cobrança.
     * @throws DomainError ASAAS_NOT_CONNECTED, TITLE_NOT_FOUND, CHARGE_NOT_POSSIBLE
     */
    async prepare(companyId: string, titleId: string): Promise<PreparedCharge> {
        const integration = await this.integrations.find(companyId);
        if (!integration)
            throw new DomainError(ErrorCode.ASAAS_NOT_CONNECTED, 'Asaas não conectado.');
        const view = await this.titles.find(companyId, titleId);
        if (!view) throw new DomainError(ErrorCode.TITLE_NOT_FOUND, 'Título não encontrado');
        const { title } = view;
        if (title.type !== 'INCOME') throw notPossible('Só contas a receber geram cobrança.');
        if (title.isOpening) throw notPossible('Títulos de implantação não geram cobrança.');
        if (title.status !== 'OPEN') throw notPossible('O título não está em aberto.');
        await this.assertSamePlan(integration, title);
        return { integration, credentials: await this.integrations.credentials(companyId), title };
    }

    /** A conta do Asaas e o histórico padrão do título precisam ser do mesmo plano de contas. */
    private async assertSamePlan(integration: AsaasIntegrationRecord, title: TitleEntity) {
        const [preset, [cash]] = await Promise.all([
            this.presets.findById(title.companyId, title.presetId),
            this.accounts.findRefsByIds(title.companyId, [integration.cashAccountId]),
        ]);
        if (preset && cash && preset.preset.billingPlanId !== cash.billingPlanId)
            throw notPossible(
                'A conta do Asaas é de outro plano de contas que o histórico padrão deste título.',
            );
    }
}
