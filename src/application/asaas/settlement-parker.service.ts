import { Inject, Injectable } from '@nestjs/common';
import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasSettlement } from '@/domain/asaas/asaas-settlement.js';
import {
    PENDING_SETTLEMENT_REPOSITORY,
    type IPendingSettlementRepository,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
    type TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { Blocker } from './settlement-blocker.js';
import { SettlementPendingNotifierService } from './settlement-pending-notifier.service.js';

/** Registra e encerra as pendências de baixa de um pagamento do Asaas. */
@Injectable()
export class SettlementParker {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(PENDING_SETTLEMENT_REPOSITORY)
        private readonly pending: IPendingSettlementRepository,
        private readonly notifier: SettlementPendingNotifierService,
    ) {}

    /** Abre a pendência da cobrança, avisa na primeira vez e devolve o id dela. */
    async park(
        charge: TitleChargeRecord,
        settlement: AsaasSettlement,
        payment: AsaasPayment,
        blocker: Blocker,
    ): Promise<string> {
        await this.charges.update(charge.id, {
            status: payment.status === 'RECEIVED' ? 'RECEIVED' : 'CONFIRMED',
        });
        const { record, created } = await this.pending.openOrUpdate({
            companyId: charge.companyId,
            chargeId: charge.id,
            titleId: charge.titleId,
            reason: blocker.reason,
            missingRole: blocker.role,
            payload: {
                principal: settlement.principal,
                interest: settlement.interest,
                fine: settlement.fine,
                discount: settlement.discount,
                paidAt: settlement.paidAt.toISOString(),
                method: settlement.method,
                message: blocker.message,
            },
        });
        if (created) {
            await this.notifier.notify(record);
            await this.pending.markNotified(record.id, new Date());
        }
        return record.id;
    }

    /** Encerra as pendências abertas da cobrança já baixada. */
    async resolve(chargeId: string, resolvedById: string | null): Promise<void> {
        await this.pending.resolveByCharge(chargeId, resolvedById);
    }
}
