import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type {
    BankConnectionRef,
    BankMovementRecord,
    MovementStatus,
    NormalizedMovement,
    PendingReason,
} from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import {
    MOVEMENT_MATCH_REPOSITORY,
    type IMovementMatchRepository,
} from '@/domain/banking/movement-match.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

export type ReconcileResult =
    { status: MovementStatus; movementId: string } | { status: 'DUPLICATE' };

/** Motor único de conciliação: dá destino às movimentações de qualquer banco, uma vez só. */
@Injectable()
export class MovementReconciler {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(MOVEMENT_MATCH_REPOSITORY) private readonly match: IMovementMatchRepository,
        private readonly createEntry: CreateEntryService,
    ) {}

    /** Registra a movimentação e a concilia com um título; sem título certo, deixa pendente. */
    async reconcile(
        connection: BankConnectionRef,
        movement: NormalizedMovement,
    ): Promise<ReconcileResult> {
        const record = await this.movements.record(connection, movement);
        if (!record) return { status: 'DUPLICATE' };
        if (movement.kind !== 'PAYMENT' || movement.direction !== 'IN')
            return this.park(record, 'UNSUPPORTED_KIND');
        const linked = await this.linkToCharge(connection, record);
        if (linked) return linked;
        return this.conciliateByPayer(connection, record);
    }

    /** Cobrança do Kontal: liga ao lançamento já feito; sem baixa ainda, a baixa por cobrança liga depois. */
    private async linkToCharge(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult | null> {
        if (!record.externalPaymentId) return null;
        const charge = await this.charges.findByPayment(connection.id, record.externalPaymentId);
        if (!charge) return null;
        if (!charge.settledEntryId) return { status: 'RECEIVED', movementId: record.id };
        const linked = await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'CONCILIATED',
            titleId: charge.titleId,
            entryId: charge.settledEntryId,
        });
        return linked ? { status: 'CONCILIATED', movementId: record.id } : { status: 'DUPLICATE' };
    }

    private async conciliateByPayer(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        const document = record.counterparty.document;
        if (!document || !(await this.match.findParty(record.companyId, document)))
            return this.park(record, 'PAYER_UNKNOWN');
        const titles = await this.match.openTitlesByDocument(record.companyId, document, 'INCOME');
        const candidates = titles.filter(title => title.remaining === record.amount);
        if (candidates.length > 1) return this.park(record, 'AMBIGUOUS');
        if (candidates.length === 0) return this.park(record, 'NO_MATCH');
        if (!record.method) return this.park(record, 'SETTLEMENT_BLOCKED');
        return this.settle(connection, record, candidates[0].id, record.method);
    }

    /** Reserva a movimentação antes de lançar; se o razão recusar, desfaz a reserva. */
    private async settle(
        connection: BankConnectionRef,
        record: BankMovementRecord,
        titleId: string,
        method: NonNullable<BankMovementRecord['method']>,
    ): Promise<ReconcileResult> {
        const entryId = randomUUID();
        const reserved = await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'CONCILIATED',
            titleId,
            entryId,
        });
        if (!reserved) return { status: 'DUPLICATE' };
        try {
            await this.createEntry.execute(record.companyId, titleId, {
                billingAccountId: connection.cashAccountId,
                principal: record.amount,
                paidAt: record.occurredAt,
                paymentMethod: method,
                description: 'Recebimento conciliado pelo extrato',
                source: 'ASAAS',
                entryId,
            });
        } catch (error) {
            if (error instanceof DomainError)
                return this.release(record, 'PENDING', blockerReason(error));
            await this.release(record, 'PENDING', 'SETTLEMENT_BLOCKED');
            throw error;
        }
        return { status: 'CONCILIATED', movementId: record.id };
    }

    private async release(
        record: BankMovementRecord,
        status: 'PENDING',
        pendingReason: PendingReason | null,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'CONCILIATED', {
            status,
            titleId: null,
            entryId: null,
            pendingReason,
        });
        return { status, movementId: record.id };
    }

    private async park(
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'RECEIVED', { status: 'PENDING', pendingReason });
        return { status: 'PENDING', movementId: record.id };
    }
}

/** Motivo da pendência a partir do bloqueio do razão. */
function blockerReason(error: DomainError): PendingReason {
    return error.code === ErrorCode.PERIOD_CLOSED ? 'PERIOD_CLOSED' : 'SETTLEMENT_BLOCKED';
}
