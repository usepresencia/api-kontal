import { Inject, Injectable } from '@nestjs/common';
import type { ReconcileResult } from '@/application/banking/reconcile-result.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import { MovementSuggester } from '@/application/banking/movement-suggester.service.js';
import {
    titleTypeOf,
    type BankConnectionRef,
    type BankMovementRecord,
    type MovementStatus,
    type PendingReason,
} from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';

/** Deixa a movimentação pendente para o dono, com ou sem sugestões, e o avisa uma vez. */
@Injectable()
export class MovementParker {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        private readonly suggester: MovementSuggester,
        private readonly notifier: MovementPendingNotifier,
    ) {}

    /** Deixa pendente com os títulos e históricos sugeridos. */
    async park(record: BankMovementRecord, pendingReason: PendingReason): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'PENDING',
            pendingReason,
            suggestions: await this.suggestionsFor(record),
        });
        return this.alert(record, pendingReason);
    }

    /** Deixa pendente sem sugestões, para o que não tem título a procurar. */
    async parkWithoutSuggestions(
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'RECEIVED', { status: 'PENDING', pendingReason });
        return this.alert(record, pendingReason);
    }

    /** Deixa a transferência pendente, com contas de ativo como sugestão. */
    async parkTransfer(
        connection: BankConnectionRef,
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        const suggestions = await this.suggester.suggest({
            companyId: record.companyId,
            document: record.counterparty.document,
            amount: record.amount,
            type: titleTypeOf(record.direction),
            transferFor: connection,
        });
        await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'PENDING',
            pendingReason,
            transferAccountId: null,
            journalId: null,
            suggestions,
        });
        return this.alert(record, pendingReason);
    }

    /** Devolve a movimentação reservada à pendência, apagando título e lançamento, com sugestões. */
    async release(
        record: BankMovementRecord,
        from: MovementStatus,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, from, {
            status: 'PENDING',
            titleId: null,
            entryId: null,
            pendingReason,
            suggestions: await this.suggestionsFor(record),
        });
        return this.alert(record, pendingReason);
    }

    /** Avisa o dono da pendência uma vez; o aviso nunca altera o destino da movimentação. */
    private async alert(
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.notifier.notify({ ...record, status: 'PENDING', pendingReason });
        return { status: 'PENDING', movementId: record.id };
    }

    private suggestionsFor(record: BankMovementRecord) {
        return this.suggester.suggest({
            companyId: record.companyId,
            document: record.counterparty.document,
            amount: record.amount,
            type: titleTypeOf(record.direction),
        });
    }
}
