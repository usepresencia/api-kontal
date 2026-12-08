import { Inject, Injectable } from '@nestjs/common';
import { bankFeeJournal } from '@/application/ledger/journal-builder.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { assertManualAccounts } from '@/domain/ledger/manual-entry.policy.js';
import { assertPeriodOpen } from '@/domain/ledger/period-lock.policy.js';
import { JournalRefType } from '@/domain/ledger/journal-ref-type.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import { LEDGER_UNIT_OF_WORK } from '@/infrastructure/persistence/persistence.tokens.js';

/** Lança a tarifa do banco: débito na conta de tarifas e crédito no caixa, uma vez por movimentação. */
@Injectable()
export class BankFeeJournaler {
    constructor(@Inject(LEDGER_UNIT_OF_WORK) private readonly uow: ILedgerUnitOfWork) {}

    /**
     * Grava o lançamento da tarifa; se a movimentação já tem lançamento, devolve o existente sem
     * gravar de novo.
     * @throws DomainError ASAAS_ACCOUNT_INVALID sem conta de tarifas, PERIOD_CLOSED,
     *   MANUAL_ENTRY_ACCOUNT_INVALID, MANUAL_ENTRY_CONTROL_ACCOUNT
     */
    async journal(
        connection: BankConnectionRef,
        record: BankMovementRecord,
    ): Promise<{ journalId: string }> {
        if (!connection.feeAccountId)
            throw new DomainError(
                ErrorCode.ASAAS_ACCOUNT_INVALID,
                'A conta de tarifas não está configurada.',
            );
        const feeAccountId = connection.feeAccountId;
        try {
            return await this.uow.run(async tx => {
                const existing = await tx.journal.find(JournalRefType.BANK_MOVEMENT, record.id);
                if (existing) return { journalId: existing.id };
                assertPeriodOpen(await tx.journal.closedThrough(record.companyId), [
                    record.occurredAt,
                ]);
                const ids = [feeAccountId, connection.cashAccountId];
                const refs = await tx.accounts.findRefs(record.companyId, ids);
                assertManualAccounts(
                    ids,
                    refs,
                    await tx.accounts.controlAccountIds(record.companyId, ids),
                );
                const entry = bankFeeJournal({
                    companyId: record.companyId,
                    movementId: record.id,
                    date: record.occurredAt,
                    amount: record.amount,
                    description: record.description.trim() || 'Tarifa do banco',
                    feeAccountId,
                    cashAccountId: connection.cashAccountId,
                });
                await tx.journal.writeAll([entry]);
                return { journalId: entry.id };
            });
        } catch (error) {
            if (error instanceof DomainError && error.code === ErrorCode.CONFLICT)
                return this.uow.run(async tx => {
                    const existing = await tx.journal.find(JournalRefType.BANK_MOVEMENT, record.id);
                    if (!existing) throw error;
                    return { journalId: existing.id };
                });
            throw error;
        }
    }
}
