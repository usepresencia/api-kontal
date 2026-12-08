import { Inject, Injectable } from '@nestjs/common';
import { transferJournal } from '@/application/ledger/journal-builder.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { AccountNature } from '@/domain/billing/account-nature.js';
import { JournalRefType } from '@/domain/ledger/journal-ref-type.js';
import { assertManualAccounts } from '@/domain/ledger/manual-entry.policy.js';
import { assertPeriodOpen } from '@/domain/ledger/period-lock.policy.js';
import type { Cents } from '@/domain/money.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import { LEDGER_UNIT_OF_WORK } from '@/infrastructure/persistence/persistence.tokens.js';

export interface TransferJournalParams {
    companyId: string;
    /** Id da movimentação que dispara o lançamento; a referência única do razão. */
    referenceId: string;
    date: Date;
    amount: Cents;
    description: string;
    debitAccountId: string;
    creditAccountId: string;
}

/** Lança a transferência entre duas contas de ativo, uma vez por referência. */
@Injectable()
export class BankTransferJournaler {
    constructor(@Inject(LEDGER_UNIT_OF_WORK) private readonly uow: ILedgerUnitOfWork) {}

    /**
     * Grava D conta de destino / C conta de origem; se a referência já tem lançamento, devolve o
     * existente sem gravar de novo.
     * @throws DomainError ASAAS_ACCOUNT_INVALID para conta que não é de ativo, PERIOD_CLOSED,
     *   MANUAL_ENTRY_ACCOUNT_INVALID, MANUAL_ENTRY_CONTROL_ACCOUNT
     */
    async journal(params: TransferJournalParams): Promise<{ journalId: string }> {
        try {
            return await this.uow.run(async tx => {
                const existing = await tx.journal.find(
                    JournalRefType.BANK_MOVEMENT,
                    params.referenceId,
                );
                if (existing) return { journalId: existing.id };
                assertPeriodOpen(await tx.journal.closedThrough(params.companyId), [params.date]);
                const ids = [params.debitAccountId, params.creditAccountId];
                const refs = await tx.accounts.findRefs(params.companyId, ids);
                assertManualAccounts(
                    ids,
                    refs,
                    await tx.accounts.controlAccountIds(params.companyId, ids),
                );
                if (refs.some(ref => ref.nature !== AccountNature.ASSET))
                    throw new DomainError(
                        ErrorCode.ASAAS_ACCOUNT_INVALID,
                        'A transferência só vale entre contas de ativo.',
                    );
                const entry = transferJournal(params);
                await tx.journal.writeAll([entry]);
                return { journalId: entry.id };
            });
        } catch (error) {
            if (error instanceof DomainError && error.code === ErrorCode.CONFLICT)
                return this.uow.run(async tx => {
                    const existing = await tx.journal.find(
                        JournalRefType.BANK_MOVEMENT,
                        params.referenceId,
                    );
                    if (!existing) throw error;
                    return { journalId: existing.id };
                });
            throw error;
        }
    }
}
