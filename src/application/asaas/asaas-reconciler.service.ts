import { Inject, Injectable, Logger } from '@nestjs/common';
import { ASAAS_GATEWAY, type IAsaasGateway } from '@/domain/asaas/asaas-gateway.port.js';
import { isPaid } from '@/domain/asaas/asaas-payment-state.js';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type AsaasIntegrationRecord,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ChargeStatus,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import { COMPANY_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { AutoSettlementService } from './auto-settlement.service.js';

/** Cobranças mais novas que isso ainda podem estar a caminho pelo webhook. */
const GRACE_MS = 15 * 60_000;
const BATCH = 200;
/** Teto de cobranças conferidas por empresa em cada rodada, para não segurar a fila. */
const MAX_PER_RUN = 2000;
const STATUS: Record<string, ChargeStatus> = {
    PENDING: 'PENDING',
    CONFIRMED: 'CONFIRMED',
    OVERDUE: 'OVERDUE',
};

/** Rede de segurança do webhook: confere as cobranças abertas e baixa as que o Asaas já recebeu. */
@Injectable()
export class AsaasReconcilerService {
    private readonly logger = new Logger(AsaasReconcilerService.name);

    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository,
        private readonly credentials: AsaasIntegrationService,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        private readonly settlement: AutoSettlementService,
    ) {}

    async run(now: Date): Promise<{ checked: number; settled: number }> {
        const total = { checked: 0, settled: 0 };
        for (const integration of await this.integrations.listConnected()) {
            try {
                const done = await this.reconcile(integration, new Date(now.getTime() - GRACE_MS));
                total.checked += done.checked;
                total.settled += done.settled;
            } catch {
                this.logger.warn('Não foi possível conferir as cobranças de uma empresa.');
            }
        }
        return total;
    }

    private async reconcile(integration: AsaasIntegrationRecord, before: Date) {
        const company = await this.companies.findById(integration.companyId);
        if (!company?.isActive) return { checked: 0, settled: 0 };
        const credentials = await this.credentials.credentials(integration.companyId);
        let checked = 0;
        let settled = 0;
        let after: string | undefined;
        let seen = 0;
        let page;
        do {
            page = await this.charges.listOpen(integration.id, before, BATCH, after);
            for (const charge of page) {
                const outcome = await this.check(
                    credentials,
                    charge.id,
                    charge.asaasPaymentId,
                    charge.status,
                );
                if (outcome === null) continue;
                checked++;
                if (outcome) settled++;
            }
            seen += page.length;
            after = page.at(-1)?.id;
        } while (page.length === BATCH && seen < MAX_PER_RUN);
        return { checked, settled };
    }

    /** `null` quando a consulta falhou, `true` quando virou baixa, `false` nos demais casos. */
    private async check(
        credentials: Awaited<ReturnType<AsaasIntegrationService['credentials']>>,
        chargeId: string,
        paymentId: string,
        known: ChargeStatus,
    ): Promise<boolean | null> {
        try {
            const payment = await this.gateway.getPayment(credentials, paymentId);
            if (isPaid(payment)) {
                await this.settlement.settle(chargeId, payment);
                return true;
            }
            const status = STATUS[payment.status];
            if (status && status !== known) await this.charges.update(chargeId, { status });
            return false;
        } catch {
            this.logger.warn('Não foi possível conferir uma cobrança no Asaas.');
            return null;
        }
    }
}
