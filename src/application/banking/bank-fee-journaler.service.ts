import { Inject, Injectable } from '@nestjs/common';
import { journalBankMovementOnce } from '@/application/banking/bank-movement-journaling.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import { LEDGER_UNIT_OF_WORK } from '@/infrastructure/persistence/persistence.tokens.js';

/**
 * Lança a tarifa do banco, uma vez por movimentação: a saída debita a conta de tarifas e credita o
 * caixa; o desconto de tarifa (entrada) faz o inverso.
 */
@Injectable()
export class BankFeeJournaler {
    constructor(@Inject(LEDGER_UNIT_OF_WORK) private readonly uow: ILedgerUnitOfWork) {}

    /**
     * Grava o lançamento da tarifa; se a movimentação já tem lançamento, devolve o existente sem
     * gravar de novo.
     * @throws DomainError BANK_ACCOUNT_INVALID sem conta de tarifas, PERIOD_CLOSED,
     *   MANUAL_ENTRY_ACCOUNT_INVALID, MANUAL_ENTRY_CONTROL_ACCOUNT
     */
    async journal(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<{ journalId: string }> {
        if (!connection.feeAccountId)
            throw new DomainError(
                ErrorCode.BANK_ACCOUNT_INVALID,
                'A conta de tarifas não está configurada.',
            );
        const discount = record.direction === 'IN';
        return journalBankMovementOnce(this.uow, {
            companyId: record.companyId,
            referenceId: record.id,
            date: record.occurredAt,
            amount: record.amount,
            description:
                record.description.trim() ||
                (discount ? 'Desconto de tarifa do banco' : 'Tarifa do banco'),
            debitAccountId: discount ? connection.cashAccountId : connection.feeAccountId,
            creditAccountId: discount ? connection.feeAccountId : connection.cashAccountId,
        });
    }
}
