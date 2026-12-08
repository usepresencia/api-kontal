import { Inject, Injectable } from '@nestjs/common';
import { MovementParker } from '@/application/banking/movement-parker.service.js';
import { blockerReason, type ReconcileResult } from '@/application/banking/reconcile-result.js';
import {
    TransferMatcher,
    type TransferMatch,
} from '@/application/banking/transfer-matcher.service.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import {
    MOVEMENT_MATCH_REPOSITORY,
    type IMovementMatchRepository,
} from '@/domain/banking/movement-match.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';

/** Dá destino às transferências entre contas da própria empresa. */
@Injectable()
export class TransferRouter {
    constructor(
        @Inject(MOVEMENT_MATCH_REPOSITORY) private readonly match: IMovementMatchRepository,
        private readonly matcher: TransferMatcher,
        private readonly parker: MovementParker,
    ) {}

    /** Transferência do banco, ou saída cujo favorecido é a própria empresa. */
    async isTransfer(record: BankMovementRecord): Promise<boolean> {
        if (record.kind === 'TRANSFER') return true;
        if (record.kind !== 'PAYMENT' || record.direction !== 'OUT') return false;
        const document = record.counterparty.document;
        if (!document) return false;
        return document === (await this.match.companyDocument(record.companyId));
    }

    /**
     * Casa a transferência com a ponta oposta de outro banco da empresa; sem par fica pendente com
     * contas de ativo como sugestão, e com mais de um par possível, como ambígua.
     */
    async route(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<ReconcileResult> {
        let match: TransferMatch;
        try {
            match = await this.matcher.match(connection, record);
        } catch (error) {
            const reason =
                error instanceof DomainError ? blockerReason(error) : 'SETTLEMENT_BLOCKED';
            await this.parker.parkTransfer(connection, record, reason);
            if (error instanceof DomainError) return { status: 'PENDING', movementId: record.id };
            throw error;
        }
        if (match.status === 'MATCHED') return { status: 'JOURNALED', movementId: record.id };
        if (match.status === 'DUPLICATE') return { status: 'DUPLICATE' };
        return this.parker.parkTransfer(
            connection,
            record,
            match.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'TRANSFER_ACCOUNT_NEEDED',
        );
    }
}
