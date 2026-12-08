import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { JournalEntryEntity } from '@/domain/entities/journal-entry.entity.js';
import type { BankMovementJournalParams } from '@/application/ledger/journal-builder.js';
import { BankTransferJournaler } from './bank-transfer-journaler.service.js';

const params: BankMovementJournalParams = {
    companyId: 'c1',
    referenceId: 'm1',
    date: new Date('2026-11-17T00:00:00Z'),
    amount: 50000,
    description: 'Transferência para a poupança',
    debitAccountId: 'dest',
    creditAccountId: 'cash1',
};

const ref = (id: string, patch: Record<string, unknown> = {}) => ({
    id,
    billingPlanId: 'plan',
    accountType: 'ANALYTIC',
    nature: 'ASSET',
    isActive: true,
    ...patch,
});

function setup(
    options: {
        existing?: { id: string } | null;
        closedThrough?: Date | null;
        refs?: ReturnType<typeof ref>[];
        controls?: string[];
        write?: () => Promise<void>;
        findAfterConflict?: { id: string } | null;
    } = {},
) {
    const written: JournalEntryEntity[] = [];
    let finds = 0;
    const tx = {
        journal: {
            find: vi.fn(() => {
                finds += 1;
                return Promise.resolve(
                    finds > 1 && options.findAfterConflict !== undefined
                        ? options.findAfterConflict
                        : (options.existing ?? null),
                );
            }),
            closedThrough: vi.fn(() => Promise.resolve(options.closedThrough ?? null)),
            writeAll: vi.fn((entries: JournalEntryEntity[]) => {
                written.push(...entries);
                return options.write ? options.write() : Promise.resolve();
            }),
        },
        accounts: {
            findRefs: vi.fn(() => Promise.resolve(options.refs ?? [ref('dest'), ref('cash1')])),
            controlAccountIds: vi.fn(() => Promise.resolve(new Set(options.controls ?? []))),
        },
    };
    const uow = { run: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
    return { journaler: new BankTransferJournaler(uow as never), tx, written };
}

describe('BankTransferJournaler', () => {
    it('grava D destino / C origem na data da movimentação, referenciando-a', async () => {
        const { journaler, written } = setup();
        const { journalId } = await journaler.journal(params);
        expect(written).toHaveLength(1);
        expect(written[0].id).toBe(journalId);
        expect(written[0]).toMatchObject({
            referenceType: 'BANK_MOVEMENT',
            referenceId: 'm1',
            date: params.date,
        });
        expect(written[0].lines).toEqual([
            { accountId: 'dest', debit: 50000, credit: 0, memo: '' },
            { accountId: 'cash1', debit: 0, credit: 50000, memo: '' },
        ]);
    });

    it('repetir devolve o lançamento existente sem gravar', async () => {
        const { journaler, tx } = setup({ existing: { id: 'j-old' } });
        expect(await journaler.journal(params)).toEqual({ journalId: 'j-old' });
        expect(tx.journal.writeAll).not.toHaveBeenCalled();
    });

    it('conflito na gravação devolve o lançamento que o outro processo gravou', async () => {
        const { journaler } = setup({
            write: () => Promise.reject(new DomainError(ErrorCode.CONFLICT, 'já existe')),
            findAfterConflict: { id: 'j-other' },
        });
        expect(await journaler.journal(params)).toEqual({ journalId: 'j-other' });
    });

    it('período fechado lança PERIOD_CLOSED sem gravar', async () => {
        const { journaler, tx } = setup({ closedThrough: new Date('2026-11-30T00:00:00Z') });
        await expect(journaler.journal(params)).rejects.toMatchObject({ code: 'PERIOD_CLOSED' });
        expect(tx.journal.writeAll).not.toHaveBeenCalled();
    });

    it.each([
        ['de despesa', { refs: [ref('dest', { nature: 'EXPENSE' }), ref('cash1')] }],
        ['de passivo', { refs: [ref('dest', { nature: 'LIABILITY' }), ref('cash1')] }],
    ])('conta %s é BANK_ACCOUNT_INVALID', async (_name, options) => {
        const { journaler, tx } = setup(options);
        await expect(journaler.journal(params)).rejects.toMatchObject({
            code: ErrorCode.BANK_ACCOUNT_INVALID,
        });
        expect(tx.journal.writeAll).not.toHaveBeenCalled();
    });

    it('conta sintética, inativa ou de controle lança erro de domínio sem gravar', async () => {
        for (const options of [
            { refs: [ref('dest', { accountType: 'SYNTHETIC' }), ref('cash1')] },
            { refs: [ref('dest', { isActive: false }), ref('cash1')] },
            { controls: ['dest'] },
        ]) {
            const { journaler, tx } = setup(options);
            await expect(journaler.journal(params)).rejects.toBeInstanceOf(DomainError);
            expect(tx.journal.writeAll).not.toHaveBeenCalled();
        }
    });
});
