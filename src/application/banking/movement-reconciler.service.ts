import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BankFeeJournaler } from '@/application/banking/bank-fee-journaler.service.js';
import { BankTitleCreator } from '@/application/banking/bank-title-creator.service.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import {
    TransferMatcher,
    type TransferMatch,
} from '@/application/banking/transfer-matcher.service.js';
import { MovementSuggester } from '@/application/banking/movement-suggester.service.js';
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
import { titleTypeOf } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import {
    MOVEMENT_MATCH_REPOSITORY,
    type IMovementMatchRepository,
} from '@/domain/banking/movement-match.repository.interface.js';
import type { MovementSuggestions } from '@/domain/banking/movement-suggestions.js';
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
        private readonly titleCreator: BankTitleCreator,
        private readonly suggester: MovementSuggester,
        private readonly notifier: MovementPendingNotifier,
        private readonly feeJournaler: BankFeeJournaler,
        private readonly transferMatcher: TransferMatcher,
    ) {}

    /** Registra a movimentação e a concilia com um título; sem título certo, deixa pendente. */
    async reconcile(
        connection: BankConnectionRef,
        movement: NormalizedMovement,
    ): Promise<ReconcileResult> {
        const record = await this.movements.record(connection, movement);
        if (!record) return { status: 'DUPLICATE' };
        return this.route(connection, record);
    }

    /**
     * Passa de novo pelo motor uma movimentação pendente (por exemplo, depois de configurar a conta
     * de tarifas). Se outra execução a pegou antes, devolve `DUPLICATE`.
     */
    async retry(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        const reserved = await this.movements.resolve(record.id, 'PENDING', {
            status: 'RECEIVED',
            pendingReason: null,
        });
        if (!reserved) return { status: 'DUPLICATE' };
        return this.route(connection, { ...record, status: 'RECEIVED', pendingReason: null });
    }

    private async route(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        if (record.kind === 'FEE' && record.direction === 'OUT')
            return this.journalFee(connection, record);
        if (record.kind === 'REFUND') return this.parkWithoutSuggestions(record, 'REFUND');
        if (await this.isTransfer(record)) return this.routeTransfer(connection, record);
        if (record.kind !== 'PAYMENT')
            return this.parkWithoutSuggestions(record, 'UNSUPPORTED_KIND');
        const linked =
            record.direction === 'IN' ? await this.linkToCharge(connection, record) : null;
        if (linked) return linked;
        return this.conciliateByPayer(connection, record);
    }

    /** Transferência do banco, ou saída cujo favorecido é a própria empresa. */
    private async isTransfer(record: BankMovementRecord): Promise<boolean> {
        if (record.kind === 'TRANSFER') return true;
        if (record.kind !== 'PAYMENT' || record.direction !== 'OUT') return false;
        const document = record.counterparty.document;
        if (!document) return false;
        return document === (await this.match.companyDocument(record.companyId));
    }

    /**
     * Transferência: casa com a ponta oposta de outro banco da empresa; sem par fica pendente com
     * contas de ativo como sugestão, e com mais de um par possível, como ambígua.
     */
    private async routeTransfer(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        let match: TransferMatch;
        try {
            match = await this.transferMatcher.match(connection, record);
        } catch (error) {
            const reason =
                error instanceof DomainError ? blockerReason(error) : 'SETTLEMENT_BLOCKED';
            await this.parkTransfer(connection, record, reason);
            if (error instanceof DomainError) return { status: 'PENDING', movementId: record.id };
            throw error;
        }
        if (match.status === 'MATCHED') return { status: 'JOURNALED', movementId: record.id };
        if (match.status === 'DUPLICATE') return { status: 'DUPLICATE' };
        return this.parkTransfer(
            connection,
            record,
            match.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'TRANSFER_ACCOUNT_NEEDED',
        );
    }

    /** Deixa a transferência pendente, com contas de ativo como sugestão. */
    private async parkTransfer(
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

    /** Tarifa: lança D tarifas / C caixa e marca JOURNALED; sem conta de tarifas, fica pendente. */
    private async journalFee(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        if (!connection.feeAccountId)
            return this.parkWithoutSuggestions(record, 'FEE_ACCOUNT_MISSING');
        try {
            await this.feeJournaler.journal(connection, record);
        } catch (error) {
            if (error instanceof DomainError)
                return this.parkWithoutSuggestions(record, blockerReason(error));
            await this.parkWithoutSuggestions(record, 'SETTLEMENT_BLOCKED');
            throw error;
        }
        const done = await this.movements.resolve(record.id, 'RECEIVED', { status: 'JOURNALED' });
        return done ? { status: 'JOURNALED', movementId: record.id } : { status: 'DUPLICATE' };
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

    /**
     * Pagador sem título aberto: cria o título pelo histórico dele e baixa. Com títulos abertos,
     * baixa o único de saldo igual ao valor; sem certeza, deixa pendente com sugestões.
     */
    private async conciliateByPayer(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        const document = record.counterparty.document;
        const type = titleTypeOf(record.direction);
        const party = document
            ? await this.match.findParty(record.companyId, document, type)
            : null;
        if (!document || !party) return this.park(record, 'PAYER_UNKNOWN');
        const titles = await this.match.openTitlesByDocument(record.companyId, document, type);
        if (titles.length === 0) return this.createTitle(connection, record, party);
        const candidates = titles.filter(title => title.remaining === record.amount);
        if (candidates.length > 1) return this.park(record, 'AMBIGUOUS');
        if (candidates.length === 0) return this.park(record, 'NO_MATCH');
        if (!record.method) return this.park(record, 'SETTLEMENT_BLOCKED');
        return this.settle(connection, record, candidates[0].id, record.method);
    }

    /** Reserva a movimentação como criada, cria o título e baixa; se falhar, devolve à pendência. */
    private async createTitle(
        connection: BankConnectionRef,
        record: BankMovementRecord,
        party: { id: string; defaultPresetId: string | null },
    ): Promise<ReconcileResult> {
        if (!party.defaultPresetId) return this.park(record, 'NO_DEFAULT_PRESET');
        if (!record.method) return this.park(record, 'SETTLEMENT_BLOCKED');
        const entryId = randomUUID();
        const reserved = await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'CREATED',
            entryId,
        });
        if (!reserved) return { status: 'DUPLICATE' };
        try {
            const { titleId } = await this.titleCreator.createAndSettle(
                connection,
                record,
                { id: party.id, presetId: party.defaultPresetId },
                record.method,
                entryId,
            );
            await this.movements.resolve(record.id, 'CREATED', { status: 'CREATED', titleId });
        } catch (error) {
            if (error instanceof DomainError)
                return this.release(record, 'CREATED', blockerReason(error));
            await this.release(record, 'CREATED', 'SETTLEMENT_BLOCKED');
            throw error;
        }
        return { status: 'CREATED', movementId: record.id };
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
                description:
                    record.direction === 'IN'
                        ? 'Recebimento conciliado pelo extrato'
                        : 'Pagamento conciliado pelo extrato',
                source: 'ASAAS',
                entryId,
            });
        } catch (error) {
            if (error instanceof DomainError)
                return this.release(record, 'CONCILIATED', blockerReason(error));
            await this.release(record, 'CONCILIATED', 'SETTLEMENT_BLOCKED');
            throw error;
        }
        return { status: 'CONCILIATED', movementId: record.id };
    }

    /** Devolve a movimentação reservada à pendência, apagando título e lançamento, com sugestões. */
    private async release(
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

    private async park(
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'PENDING',
            pendingReason,
            suggestions: await this.suggestionsFor(record),
        });
        return this.alert(record, pendingReason);
    }

    private async parkWithoutSuggestions(
        record: BankMovementRecord,
        pendingReason: PendingReason,
    ): Promise<ReconcileResult> {
        await this.movements.resolve(record.id, 'RECEIVED', { status: 'PENDING', pendingReason });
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

    private suggestionsFor(record: BankMovementRecord): Promise<MovementSuggestions> {
        return this.suggester.suggest({
            companyId: record.companyId,
            document: record.counterparty.document,
            amount: record.amount,
            type: titleTypeOf(record.direction),
        });
    }
}

/** Motivo da pendência a partir do bloqueio do razão. */
function blockerReason(error: DomainError): PendingReason {
    return error.code === ErrorCode.PERIOD_CLOSED ? 'PERIOD_CLOSED' : 'SETTLEMENT_BLOCKED';
}
