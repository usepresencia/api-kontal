import { Inject, Injectable } from '@nestjs/common';
import {
    BANK_CONNECTION_REPOSITORY,
    type IBankConnectionRepository,
} from '@/domain/banking/bank-connection.repository.interface.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
    type MovementResolution,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

/** Status em que a movimentação fica reservada enquanto a decisão do dono é lançada. */
export type ReservedStatus = 'CONCILIATED' | 'CREATED' | 'JOURNALED';

export const notPending = () =>
    new DomainError(ErrorCode.BANK_MOVEMENT_NOT_PENDING, 'A movimentação já foi resolvida.');

/** Passos comuns às decisões do dono: achar a pendência, reservá-la antes de lançar e desfazer se falhar. */
@Injectable()
export class MovementDecisionReserver {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        @Inject(BANK_CONNECTION_REPOSITORY)
        private readonly connections: IBankConnectionRepository,
    ) {}

    /**
     * Acha a movimentação pendente da empresa.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING
     */
    async pendingOf(companyId: string, id: string): Promise<BankMovementRecord> {
        const record = await this.movements.findById(companyId, id);
        if (!record)
            throw new DomainError(
                ErrorCode.BANK_MOVEMENT_NOT_FOUND,
                'Movimentação não encontrada.',
            );
        if (record.status !== 'PENDING') throw notPending();
        return record;
    }

    /** Conexão bancária da movimentação. */
    async connectionOf(record: BankMovementRecord): Promise<BankConnectionRef> {
        const connection = await this.connections.findById(record.connectionId);
        if (!connection)
            throw new DomainError(ErrorCode.BANK_MOVEMENT_NOT_FOUND, 'Conexão não encontrada.');
        return connection;
    }

    /**
     * Troca PENDING por `status` registrando quem decidiu.
     * @throws DomainError BANK_MOVEMENT_NOT_PENDING quando outra decisão chegou antes
     */
    async reserve(
        record: BankMovementRecord,
        status: ReservedStatus,
        userId: string,
        patch: Pick<MovementResolution, 'titleId' | 'entryId' | 'transferAccountId'>,
    ): Promise<void> {
        const reserved = await this.movements.resolve(record.id, 'PENDING', {
            status,
            ...patch,
            resolvedById: userId,
        });
        if (!reserved) throw notPending();
    }

    /** Executa a baixa já reservada; se falhar, devolve a movimentação à pendência e relança. */
    async undoOnFailure<T>(
        record: BankMovementRecord,
        reserved: ReservedStatus,
        action: () => Promise<T>,
        clear: Partial<MovementResolution> = {},
    ): Promise<T> {
        try {
            return await action();
        } catch (error) {
            await this.movements.resolve(record.id, reserved, {
                status: 'PENDING',
                titleId: null,
                entryId: null,
                pendingReason: record.pendingReason,
                ...clear,
                resolvedById: null,
            });
            throw error;
        }
    }
}
