import { Inject, Injectable } from '@nestjs/common';
import { journalBankMovementOnce } from '@/application/banking/bank-movement-journaling.js';
import type { BankMovementJournalParams } from '@/application/ledger/journal-builder.js';
import { AccountNature } from '@/domain/billing/account-nature.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import { LEDGER_UNIT_OF_WORK } from '@/infrastructure/persistence/persistence.tokens.js';

/** Lança a transferência entre duas contas de ativo, uma vez por referência. */
@Injectable()
export class BankTransferJournaler {
    constructor(@Inject(LEDGER_UNIT_OF_WORK) private readonly uow: ILedgerUnitOfWork) {}

    /**
     * Grava D conta de destino / C conta de origem; se a referência já tem lançamento, devolve o
     * existente sem gravar de novo.
     * @throws DomainError BANK_ACCOUNT_INVALID para conta que não é de ativo, PERIOD_CLOSED,
     *   MANUAL_ENTRY_ACCOUNT_INVALID, MANUAL_ENTRY_CONTROL_ACCOUNT
     */
    journal(params: BankMovementJournalParams): Promise<{ journalId: string }> {
        return journalBankMovementOnce(this.uow, params, refs => {
            if (refs.some(ref => ref.nature !== AccountNature.ASSET))
                throw new DomainError(
                    ErrorCode.BANK_ACCOUNT_INVALID,
                    'A transferência só vale entre contas de ativo.',
                );
        });
    }
}
