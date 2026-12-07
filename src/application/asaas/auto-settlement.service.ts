import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import { toSettlement, type AsaasSettlement } from '@/domain/asaas/asaas-settlement.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
    type TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import type { IEntryReadRepository } from '@/domain/repositories/entry-read.repository.interface.js';
import { ENTRY_READ_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { blockerOf, incompleteSettlement, type Blocker } from './settlement-blocker.js';
import { SettlementChecker } from './settlement-checker.service.js';
import { SettlementParker } from './settlement-parker.service.js';

type SettleResult =
    | { result: 'SETTLED'; entryId: string }
    | { result: 'PENDING'; pendingId: string }
    | { result: 'ALREADY' };

/** Um claim mais novo que isso ainda pode ter a baixa em andamento em outro processo. */
const IN_FLIGHT_MS = 2 * 60_000;

/** Dá baixa no título quando o Asaas confirma o pagamento; o que não pode ser lançado vira pendência. */
@Injectable()
export class AutoSettlementService {
    private readonly logger = new Logger(AutoSettlementService.name);

    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(ENTRY_READ_REPOSITORY) private readonly entries: IEntryReadRepository,
        private readonly createEntry: CreateEntryService,
        private readonly checker: SettlementChecker,
        private readonly parker: SettlementParker,
        @Optional()
        @Inject(BANK_MOVEMENT_REPOSITORY)
        private readonly movements?: IBankMovementRepository,
    ) {}

    /** Baixa a cobrança paga, no máximo uma vez; devolve `ALREADY` se já foi baixada. */
    async settle(
        chargeId: string,
        payment: AsaasPayment,
        resolvedById: string | null = null,
    ): Promise<SettleResult> {
        const charge = await this.charges.findById(chargeId);
        if (!charge) return { result: 'ALREADY' };
        if (charge.settledEntryId) {
            if (await this.entryExists(charge, charge.settledEntryId)) return { result: 'ALREADY' };
            if (Date.now() - charge.updatedAt.getTime() < IN_FLIGHT_MS)
                return { result: 'ALREADY' };
        }
        let settlement: AsaasSettlement;
        try {
            settlement = toSettlement(payment);
        } catch {
            return this.parked(charge, incompleteSettlement(payment), payment, {
                reason: 'OTHER',
                role: null,
                message: 'O Asaas não informou a data ou o meio do pagamento; confira no Asaas.',
            });
        }
        const blocker = await this.checker.check(charge, payment, settlement);
        if (blocker) return this.parked(charge, settlement, payment, blocker);
        const entryId = randomUUID();
        if (!(await this.charges.claimSettlement(charge.id, charge.settledEntryId, entryId)))
            return { result: 'ALREADY' };
        try {
            await this.createEntry.execute(charge.companyId, charge.titleId, {
                billingAccountId: (await this.integrations.find(charge.companyId))!.cashAccountId,
                principal: settlement.principal,
                interest: settlement.interest,
                fine: settlement.fine,
                discount: settlement.discount,
                paidAt: settlement.paidAt,
                paymentMethod: settlement.method,
                description: 'Recebimento via Asaas',
                source: 'ASAAS',
                entryId,
            });
        } catch (error) {
            await this.charges.claimSettlement(charge.id, entryId, charge.settledEntryId);
            if (error instanceof DomainError)
                return this.parked(charge, settlement, payment, blockerOf(error, settlement));
            throw error;
        }
        await this.charges.update(charge.id, {
            status: 'RECEIVED',
            paidMethod: settlement.method,
            lastError: null,
        });
        await this.parker.resolve(charge.id, resolvedById);
        await this.linkMovement(charge, entryId);
        return { result: 'SETTLED', entryId };
    }

    /** Liga ao lançamento a movimentação do extrato que já chegou para o mesmo pagamento; falha não desfaz a baixa. */
    private async linkMovement(charge: TitleChargeRecord, entryId: string): Promise<void> {
        if (!this.movements) return;
        try {
            const movement = await this.movements.findByPayment(
                charge.integrationId,
                charge.asaasPaymentId,
            );
            if (movement?.status !== 'RECEIVED') return;
            await this.movements.resolve(movement.id, 'RECEIVED', {
                status: 'CONCILIATED',
                titleId: charge.titleId,
                entryId,
            });
        } catch {
            this.logger.warn('Não foi possível ligar a baixa à movimentação do banco.');
        }
    }

    private async parked(
        charge: TitleChargeRecord,
        settlement: AsaasSettlement,
        payment: AsaasPayment,
        blocker: Blocker,
    ): Promise<SettleResult> {
        return {
            result: 'PENDING',
            pendingId: await this.parker.park(charge, settlement, payment, blocker),
        };
    }

    private async entryExists(charge: TitleChargeRecord, entryId: string): Promise<boolean> {
        return (await this.entries.find(charge.companyId, entryId)) !== null;
    }
}
