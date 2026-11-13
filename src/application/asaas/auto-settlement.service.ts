import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import { toSettlement, type AsaasSettlement } from '@/domain/asaas/asaas-settlement.js';
import {
    PENDING_SETTLEMENT_REPOSITORY,
    type IPendingSettlementRepository,
    type PendingReason,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
    type TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IEntryReadRepository } from '@/domain/repositories/entry-read.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    ENTRY_READ_REPOSITORY,
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { SettlementPendingNotifierService } from './settlement-pending-notifier.service.js';

export type SettleResult =
    | { result: 'SETTLED'; entryId: string }
    | { result: 'PENDING'; pendingId: string }
    | { result: 'ALREADY' };

interface Blocker {
    reason: PendingReason;
    role: string | null;
    message: string;
}

/** Diferença aceita entre o total pago e principal mais juros, em centavos (arredondamento). */
const TOLERANCE_CENTS = 1;
const cents = (reais: number) => Math.round(reais * 100);
/** Um claim mais novo que isso ainda pode ter a baixa em andamento em outro processo. */
const IN_FLIGHT_MS = 2 * 60_000;

/** Dá baixa no título quando o Asaas confirma o pagamento; o que não pode ser lançado vira pendência. */
@Injectable()
export class AutoSettlementService {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(PENDING_SETTLEMENT_REPOSITORY)
        private readonly pending: IPendingSettlementRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        @Inject(ENTRY_READ_REPOSITORY) private readonly entries: IEntryReadRepository,
        private readonly createEntry: CreateEntryService,
        private readonly notifier: SettlementPendingNotifierService,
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
            return this.park(charge, this.incomplete(payment), payment, {
                reason: 'OTHER',
                role: null,
                message: 'O Asaas não informou a data ou o meio do pagamento; confira no Asaas.',
            });
        }
        const blocker = await this.blocker(charge, payment, settlement);
        if (blocker) return this.park(charge, settlement, payment, blocker);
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
                return this.park(charge, settlement, payment, this.blockerOf(error, settlement));
            throw error;
        }
        await this.charges.update(charge.id, {
            status: 'RECEIVED',
            paidMethod: settlement.method,
            lastError: null,
        });
        await this.pending.resolveByCharge(charge.id, resolvedById);
        return { result: 'SETTLED', entryId };
    }

    private async entryExists(charge: TitleChargeRecord, entryId: string): Promise<boolean> {
        return (await this.entries.find(charge.companyId, entryId)) !== null;
    }

    private async blocker(
        charge: TitleChargeRecord,
        payment: AsaasPayment,
        settlement: AsaasSettlement,
    ): Promise<Blocker | null> {
        const view = await this.titles.find(charge.companyId, charge.titleId);
        if (!view || view.title.status !== 'OPEN')
            return {
                reason: 'TITLE_NOT_OPEN',
                role: null,
                message: 'O título já estava baixado quando o pagamento chegou.',
            };
        if (settlement.principal !== cents(charge.amount))
            return {
                reason: 'OTHER',
                role: null,
                message: 'O valor pago é diferente do valor cobrado; confira no Asaas.',
            };
        const expected = settlement.principal + settlement.interest + settlement.fine;
        if (Math.abs(cents(payment.value) - expected) > TOLERANCE_CENTS)
            return {
                reason: 'OTHER',
                role: null,
                message: 'O total pago não confere com o valor mais os encargos; confira no Asaas.',
            };
        const found = await this.presets.findById(charge.companyId, view.title.presetId);
        const accounts = found?.preset.accounts;
        if (settlement.interest + settlement.fine > 0 && !accounts?.interestIncome)
            return {
                reason: 'MISSING_ROLE',
                role: 'interestIncome',
                message: 'Falta a conta de juros recebidos no histórico padrão do título.',
            };
        if (settlement.discount > 0 && !accounts?.discountGranted)
            return {
                reason: 'MISSING_ROLE',
                role: 'discountGranted',
                message: 'Falta a conta de descontos concedidos no histórico padrão do título.',
            };
        return null;
    }

    private blockerOf(error: DomainError, settlement: AsaasSettlement): Blocker {
        if (error.code === ErrorCode.PERIOD_CLOSED)
            return {
                reason: 'PERIOD_CLOSED',
                role: null,
                message: 'A data do pagamento cai em um período contábil fechado.',
            };
        if (error.code === ErrorCode.TITLE_NOT_OPEN)
            return {
                reason: 'TITLE_NOT_OPEN',
                role: null,
                message: 'O título já estava baixado quando o pagamento chegou.',
            };
        if (error.code === ErrorCode.SETTLEMENT_NOT_POSTABLE)
            return {
                reason: 'MISSING_ROLE',
                role: settlement.discount > 0 ? 'discountGranted' : 'interestIncome',
                message: 'Falta uma conta no histórico padrão do título para lançar a baixa.',
            };
        return { reason: 'OTHER', role: null, message: error.message.slice(0, 200) };
    }

    /** Valores do que o Asaas informou, para registrar a pendência quando o pagamento veio incompleto. */
    private incomplete(payment: AsaasPayment): AsaasSettlement {
        return {
            principal: cents(payment.originalValue),
            interest: cents(payment.interestValue),
            fine: cents(payment.fineValue),
            discount: cents(payment.discountValue),
            paidAt: new Date(),
            method: 'PIX',
        };
    }

    private async park(
        charge: TitleChargeRecord,
        settlement: AsaasSettlement,
        payment: AsaasPayment,
        blocker: Blocker,
    ): Promise<SettleResult> {
        // O dinheiro já foi pago no Asaas: a cobrança deixa de aparecer como aberta.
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
        return { result: 'PENDING', pendingId: record.id };
    }
}
