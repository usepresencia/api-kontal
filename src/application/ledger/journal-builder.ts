import { randomUUID } from 'node:crypto';
import { JournalEntryEntity, type JournalLine } from '@/domain/entities/journal-entry.entity.js';
import type { TitleEntity } from '@/domain/entities/title.entity.js';
import type { Cents } from '@/domain/money.js';
import { JournalRefType } from '@/domain/ledger/journal-ref-type.js';
import { creationLines, reversalDate, reverseLines } from '@/domain/ledger/posting.policy.js';

/** Lançamento de criação do título, na data de emissão (ou de implantação), pelo saldo em aberto. */
export function creationJournal(title: TitleEntity): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: title.companyId,
        date: title.openingDate ?? title.issueDate,
        description: `Título: ${title.description} - criação`,
        referenceType: JournalRefType.TITLE_CREATION,
        referenceId: title.id,
        lines: creationLines(
            {
                type: title.type,
                controlAccountId: title.controlAccountId,
                resultAccountId: title.resultAccountId,
            },
            title.remainingAmount,
            title.description,
        ),
    });
}

/** Estorno de um lançamento: linhas invertidas, na data mais tardia entre o evento e o original. */
export function reversalJournal(params: {
    original: JournalEntryEntity;
    referenceType: JournalRefType;
    referenceId: string;
    eventDate: Date;
    description: string;
}): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: params.original.companyId,
        date: reversalDate(params.eventDate, params.original.date),
        description: params.description,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        lines: reverseLines(params.original.lines, 'Estorno'),
    });
}

/** Lançamento de uma baixa (pagamento ou perda) com as linhas já montadas. */
export function settlementJournal(params: {
    title: TitleEntity;
    entryId: string;
    date: Date;
    description: string;
    lines: readonly JournalLine[];
}): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: params.title.companyId,
        date: params.date,
        description: params.description,
        referenceType: JournalRefType.SETTLEMENT,
        referenceId: params.entryId,
        lines: params.lines,
    });
}

/** Lançamento manual: referência ao próprio id. */
export function manualJournal(params: {
    companyId: string;
    date: Date;
    description: string;
    lines: readonly JournalLine[];
}): JournalEntryEntity {
    const id = randomUUID();
    return JournalEntryEntity.create({
        id,
        companyId: params.companyId,
        date: params.date,
        description: params.description,
        referenceType: JournalRefType.MANUAL,
        referenceId: id,
        lines: params.lines,
    });
}

/** Tarifa do banco: D conta de tarifas / C caixa do banco, referenciando a movimentação. */
export function bankFeeJournal(params: {
    companyId: string;
    movementId: string;
    date: Date;
    amount: Cents;
    description: string;
    feeAccountId: string;
    cashAccountId: string;
}): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: params.companyId,
        date: params.date,
        description: params.description,
        referenceType: JournalRefType.BANK_MOVEMENT,
        referenceId: params.movementId,
        lines: [
            { accountId: params.feeAccountId, debit: params.amount, credit: 0, memo: '' },
            { accountId: params.cashAccountId, debit: 0, credit: params.amount, memo: '' },
        ],
    });
}

/** Transferência entre contas de ativo: D conta de destino / C conta de origem, referenciando a movimentação. */
export function transferJournal(params: {
    companyId: string;
    referenceId: string;
    date: Date;
    amount: Cents;
    description: string;
    debitAccountId: string;
    creditAccountId: string;
}): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: params.companyId,
        date: params.date,
        description: params.description,
        referenceType: JournalRefType.BANK_MOVEMENT,
        referenceId: params.referenceId,
        lines: [
            { accountId: params.debitAccountId, debit: params.amount, credit: 0, memo: '' },
            { accountId: params.creditAccountId, debit: 0, credit: params.amount, memo: '' },
        ],
    });
}

/** Estorno de lançamento manual: linhas invertidas, na data mais tardia entre hoje e a do original. */
export function manualReversalJournal(params: {
    original: JournalEntryEntity;
    today: Date;
    description?: string;
}): JournalEntryEntity {
    return reversalJournal({
        original: params.original,
        referenceType: JournalRefType.MANUAL_REVERSAL,
        referenceId: params.original.id,
        eventDate: params.today,
        description: params.description ?? `Estorno: ${params.original.description}`,
    });
}

/** Lançamento de apuração do exercício, referenciando o fechamento. */
export function closingJournal(params: {
    companyId: string;
    closingId: string;
    date: Date;
    lines: readonly JournalLine[];
}): JournalEntryEntity {
    return JournalEntryEntity.create({
        id: randomUUID(),
        companyId: params.companyId,
        date: params.date,
        description: 'Apuração do resultado do exercício',
        referenceType: JournalRefType.CLOSING,
        referenceId: params.closingId,
        lines: params.lines,
    });
}

/** Estorno da apuração: linhas invertidas na mesma data, com o mesmo fechamento como referência. */
export function closingReversalJournal(original: JournalEntryEntity): JournalEntryEntity {
    return reversalJournal({
        original,
        referenceType: JournalRefType.CLOSING_REVERSAL,
        referenceId: original.referenceId,
        eventDate: original.date,
        description: 'Estorno da apuração do resultado do exercício',
    });
}
