import { Inject, Injectable } from '@nestjs/common';
import { BankFeeJournaler } from '@/application/banking/bank-fee-journaler.service.js';
import { BankTransferJournaler } from '@/application/banking/bank-transfer-journaler.service.js';
import { MovementDecisionReserver } from '@/application/banking/movement-decision-reserver.service.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

/** Pendências que o dono registra direto no razão: tarifa do banco e transferência entre contas. */
@Injectable()
export class BankMovementRegistrar {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        private readonly reserver: MovementDecisionReserver,
        private readonly feeJournaler: BankFeeJournaler,
        private readonly transferJournaler: BankTransferJournaler,
    ) {}

    /**
     * Registra a saída pendente como tarifa do banco: lança D conta de tarifas / C caixa.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING, VALIDATION_ERROR
     *   para entrada, BANK_ACCOUNT_INVALID sem conta de tarifas e os bloqueios do lançamento
     */
    async registerFee(companyId: string, userId: string, id: string): Promise<void> {
        const record = await this.reserver.pendingOf(companyId, id);
        if (record.direction !== 'OUT')
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'Só saídas podem ser registradas como tarifa.',
            );
        const connection = await this.reserver.connectionOf(record);
        if (!connection.feeAccountId)
            throw new DomainError(
                ErrorCode.BANK_ACCOUNT_INVALID,
                'Configure a conta de tarifas antes de registrar tarifas.',
            );
        await this.reserver.reserve(record, 'JOURNALED', userId, {});
        await this.reserver.undoOnFailure(record, 'JOURNALED', () =>
            this.feeJournaler.journal(connection, record),
        );
    }

    /**
     * Registra a pendência como transferência entre o caixa da conexão e a conta de ativo escolhida:
     * saída lança D conta escolhida / C caixa; entrada, D caixa / C conta escolhida.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING,
     *   BANK_ACCOUNT_INVALID para a conta do próprio caixa ou que não é de ativo e os bloqueios
     *   do lançamento
     */
    async registerTransfer(
        companyId: string,
        userId: string,
        id: string,
        accountId: string,
    ): Promise<void> {
        const record = await this.reserver.pendingOf(companyId, id);
        const connection = await this.reserver.connectionOf(record);
        if (accountId === connection.cashAccountId)
            throw new DomainError(
                ErrorCode.BANK_ACCOUNT_INVALID,
                'Escolha uma conta diferente do caixa do banco.',
            );
        const outgoing = record.direction === 'OUT';
        await this.reserver.reserve(record, 'JOURNALED', userId, { transferAccountId: accountId });
        const journalId = await this.reserver.undoOnFailure(
            record,
            'JOURNALED',
            async () =>
                (
                    await this.transferJournaler.journal({
                        companyId,
                        referenceId: record.id,
                        date: record.occurredAt,
                        amount: record.amount,
                        description: record.description.trim() || 'Transferência do banco',
                        debitAccountId: outgoing ? accountId : connection.cashAccountId,
                        creditAccountId: outgoing ? connection.cashAccountId : accountId,
                    })
                ).journalId,
            { transferAccountId: null },
        );
        await this.movements.resolve(record.id, 'JOURNALED', { status: 'JOURNALED', journalId });
    }
}
