import { assertManualAccounts } from '@/domain/ledger/manual-entry.policy.js';
import { assertPeriodOpen } from '@/domain/ledger/period-lock.policy.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { JournalRefType } from '@/domain/ledger/journal-ref-type.js';
import type { AccountRef } from '@/domain/billing/account-ref.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import {
    bankMovementJournal,
    type BankMovementJournalParams,
} from '@/application/ledger/journal-builder.js';

/**
 * Grava o lançamento da movimentação do banco uma só vez: com lançamento já existente para a
 * referência, devolve o dele; `checkAccounts` recebe as contas antes de gravar e pode recusá-las.
 * @throws DomainError PERIOD_CLOSED, MANUAL_ENTRY_ACCOUNT_INVALID, MANUAL_ENTRY_CONTROL_ACCOUNT e o
 *   que `checkAccounts` lançar
 */
export async function journalBankMovementOnce(
    uow: ILedgerUnitOfWork,
    params: BankMovementJournalParams,
    checkAccounts: (refs: AccountRef[]) => void = () => undefined,
): Promise<{ journalId: string }> {
    try {
        return await uow.run(async tx => {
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
            checkAccounts(refs);
            const entry = bankMovementJournal(params);
            await tx.journal.writeAll([entry]);
            return { journalId: entry.id };
        });
    } catch (error) {
        if (error instanceof DomainError && error.code === ErrorCode.CONFLICT)
            return uow.run(async tx => {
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
