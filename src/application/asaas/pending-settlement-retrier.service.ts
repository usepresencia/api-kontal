import { Inject, Injectable } from '@nestjs/common';
import { ASAAS_GATEWAY, type IAsaasGateway } from '@/domain/asaas/asaas-gateway.port.js';
import { isPaid } from '@/domain/asaas/asaas-payment-state.js';
import type { PendingSettlementRecord } from '@/domain/asaas/pending-settlement.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { AutoSettlementService } from './auto-settlement.service.js';

/** Resultado de tentar a baixa de uma pendência. */
export type RetryOutcome = 'NO_CHARGE' | 'UNPAID' | 'PENDING' | 'SETTLED';

/** Refaz a baixa de uma pendência com os dados atuais do pagamento no Asaas. */
@Injectable()
export class PendingSettlementRetrier {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        private readonly integrations: AsaasIntegrationService,
        private readonly settlement: AutoSettlementService,
    ) {}

    /** Consulta o pagamento da cobrança da pendência e, se estiver pago, tenta dar a baixa. */
    async attempt(
        companyId: string,
        userId: string,
        pending: PendingSettlementRecord,
    ): Promise<RetryOutcome> {
        const charge = await this.charges.findById(pending.chargeId);
        if (!charge) return 'NO_CHARGE';
        const payment = await this.gateway.getPayment(
            await this.integrations.credentials(companyId),
            charge.asaasPaymentId,
        );
        if (!isPaid(payment)) return 'UNPAID';
        const result = await this.settlement.settle(charge.id, payment, userId);
        return result.result === 'PENDING' ? 'PENDING' : 'SETTLED';
    }
}
