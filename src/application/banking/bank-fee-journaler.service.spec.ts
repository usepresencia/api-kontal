import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { JournalEntryEntity } from '@/domain/entities/journal-entry.entity.js';
import { BankFeeJournaler } from './bank-fee-journaler.service.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'cash1',
    feeAccountId: 'fee1',
};

const record = {
    id: 'm1',
    companyId: 'c1',
    amount: 199,
    occurredAt: new Date('2026-11-17T00:00:00Z'),
    description: 'Taxa do Pix',
} as BankMovementRecord;

const ref = (id: string, patch: Record<string, unknown> = {}) => ({
    id,
    billingPlanId: 'plan',
    accountType: 'ANALYTIC',
    nature: 'EXPENSE',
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
                const found =
                    finds > 1 && options.findAfterConflict !== undefined
                        ? options.findAfterConflict
                        : (options.existing ?? null);
                return Promise.resolve(found);
            }),
            closedThrough: vi.fn(() => Promise.resolve(options.closedThrough ?? null)),
            writeAll: vi.fn((entries: JournalEntryEntity[]) => {
                written.push(...entries);
                return options.write ? options.write() : Promise.resolve();
            }),
        },
        accounts: {
            findRefs: vi.fn(() =>
                Promise.resolve(options.refs ?? [ref('fee1'), ref('cash1', { nature: 'ASSET' })]),
            ),
            controlAccountIds: vi.fn(() => Promise.resolve(new Set(options.controls ?? []))),
        },
    };
    const uow = { run: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
    return { journaler: new BankFeeJournaler(uow as never), tx, written };
}

describe('BankFeeJournaler', () => {
    it('grava D conta de tarifas / C caixa na data da movimentação, referenciando-a', async () => {
        const { journaler, written } = setup();
        const { journalId } = await journaler.journal(connection, record);
        expect(written).toHaveLength(1);
        const entry = written[0];
        expect(entry.id).toBe(journalId);
        expect(entry).toMatchObject({
            companyId: 'c1',
            referenceType: 'BANK_MOVEMENT',
            referenceId: 'm1',
            description: 'Taxa do Pix',
            date: record.occurredAt,
        });
        expect(entry.lines).toEqual([
            { accountId: 'fee1', debit: 199, credit: 0, memo: '' },
            { accountId: 'cash1', debit: 0, credit: 199, memo: '' },
        ]);
    });

    it('desconto de tarifa (entrada) grava D caixa / C conta de tarifas', async () => {
        const { journaler, written } = setup();
        await journaler.journal(connection, {
            ...record,
            direction: 'IN',
            description: 'Desconto na tarifa',
        });
        expect(written[0].description).toBe('Desconto na tarifa');
        expect(written[0].lines).toEqual([
            { accountId: 'cash1', debit: 199, credit: 0, memo: '' },
            { accountId: 'fee1', debit: 0, credit: 199, memo: '' },
        ]);
    });

    it('chamado de novo devolve o lançamento existente sem gravar', async () => {
        const { journaler, tx } = setup({ existing: { id: 'j-old' } });
        expect(await journaler.journal(connection, record)).toEqual({ journalId: 'j-old' });
        expect(tx.journal.writeAll).not.toHaveBeenCalled();
    });

    it('corrida: conflito na gravação devolve o lançamento que o outro gravou', async () => {
        const { journaler } = setup({
            write: () => Promise.reject(new DomainError(ErrorCode.CONFLICT, 'já existe')),
            findAfterConflict: { id: 'j-other' },
        });
        expect(await journaler.journal(connection, record)).toEqual({ journalId: 'j-other' });
    });

    it('descrição vazia vira "Tarifa do banco"', async () => {
        const { journaler, written } = setup();
        await journaler.journal(connection, { ...record, description: ' ' });
        expect(written[0].description).toBe('Tarifa do banco');
    });

    it('período fechado lança PERIOD_CLOSED sem gravar', async () => {
        const { journaler, tx } = setup({ closedThrough: new Date('2026-11-30T00:00:00Z') });
        await expect(journaler.journal(connection, record)).rejects.toMatchObject({
            code: 'PERIOD_CLOSED',
        });
        expect(tx.journal.writeAll).not.toHaveBeenCalled();
    });

    it('conta inativa, sintética ou de controle lança erro de domínio sem gravar', async () => {
        for (const setupOptions of [
            { refs: [ref('fee1', { isActive: false }), ref('cash1')] },
            { refs: [ref('fee1', { accountType: 'SYNTHETIC' }), ref('cash1')] },
            { controls: ['cash1'] },
        ]) {
            const { journaler, tx } = setup(setupOptions);
            await expect(journaler.journal(connection, record)).rejects.toBeInstanceOf(DomainError);
            expect(tx.journal.writeAll).not.toHaveBeenCalled();
        }
    });

    it('sem conta de tarifas na conexão recusa', async () => {
        const { journaler } = setup();
        await expect(
            journaler.journal({ ...connection, feeAccountId: null }, record),
        ).rejects.toMatchObject({ code: 'BANK_ACCOUNT_INVALID' });
    });
});
