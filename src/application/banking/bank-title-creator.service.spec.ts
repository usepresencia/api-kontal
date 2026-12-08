import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { BankTitleCreator } from './bank-title-creator.service.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'cash1',
    feeAccountId: null,
};

const record = (patch: Partial<BankMovementRecord> = {}) =>
    ({
        id: 'm1',
        companyId: 'c1',
        direction: 'IN',
        amount: 15000,
        occurredAt: new Date('2026-11-17T00:00:00Z'),
        description: 'Cobrança recebida',
        ...patch,
    }) as BankMovementRecord;

function setup(
    options: {
        createTitle?: () => Promise<unknown>;
        createEntry?: () => Promise<unknown>;
        deleteTitle?: () => Promise<unknown>;
    } = {},
) {
    type Call = (...args: unknown[]) => Promise<unknown>;
    const titles = {
        execute: vi.fn<Call>(
            options.createTitle ?? (() => Promise.resolve({ title: { id: 'tnew' } })),
        ),
    };
    const entries = { execute: vi.fn<Call>(options.createEntry ?? (() => Promise.resolve({}))) };
    const deletes = { execute: vi.fn<Call>(options.deleteTitle ?? (() => Promise.resolve())) };
    const creator = new BankTitleCreator(titles as never, deletes as never, entries as never);
    return { creator, titles, entries, deletes };
}

const party = { id: 'p1', presetId: 'h1' };

describe('BankTitleCreator.createAndSettle', () => {
    it('cria o título a receber pelo histórico do pagador, sem cobrança nem aviso ao cliente', async () => {
        const { creator, titles } = setup();
        await creator.createAndSettle(connection, record(), party, 'PIX', 'e1');
        expect(titles.execute).toHaveBeenCalledWith('c1', {
            partyId: 'p1',
            presetId: 'h1',
            type: 'INCOME',
            description: 'Cobrança recebida',
            amount: 15000,
            issueDate: new Date('2026-11-17T00:00:00Z'),
            expirationDate: new Date('2026-11-17T00:00:00Z'),
            charge: { enabled: false },
            notifyParty: false,
        });
    });

    it('descrição vazia vira "Recebimento do banco" e a longa é cortada em 255', async () => {
        const empty = setup();
        await empty.creator.createAndSettle(
            connection,
            record({ description: '  ' }),
            party,
            'PIX',
            'e1',
        );
        expect(empty.titles.execute.mock.calls[0][1]).toMatchObject({
            description: 'Recebimento do banco',
        });
        const long = setup();
        await long.creator.createAndSettle(
            connection,
            record({ description: 'x'.repeat(400) }),
            party,
            'PIX',
            'e1',
        );
        expect(
            (long.titles.execute.mock.calls[0][1] as { description: string }).description,
        ).toHaveLength(255);
    });

    it('baixa o título criado, na conta do banco, com o id do lançamento reservado', async () => {
        const { creator, entries } = setup();
        const result = await creator.createAndSettle(connection, record(), party, 'PIX', 'e1');
        expect(result).toEqual({ titleId: 'tnew' });
        expect(entries.execute).toHaveBeenCalledWith('c1', 'tnew', {
            billingAccountId: 'cash1',
            principal: 15000,
            paidAt: new Date('2026-11-17T00:00:00Z'),
            paymentMethod: 'PIX',
            description: 'Recebimento conciliado pelo extrato',
            source: 'ASAAS',
            entryId: 'e1',
        });
    });

    it('baixa recusada exclui o título criado e relança o erro', async () => {
        const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
        const { creator, deletes } = setup({ createEntry: () => Promise.reject(error) });
        await expect(
            creator.createAndSettle(connection, record(), party, 'PIX', 'e1'),
        ).rejects.toBe(error);
        expect(deletes.execute).toHaveBeenCalledWith('c1', 'tnew');
    });

    it('falha ao excluir o título não esconde o erro da baixa', async () => {
        const error = new DomainError(ErrorCode.PERIOD_CLOSED, 'Período fechado');
        const { creator } = setup({
            createEntry: () => Promise.reject(error),
            deleteTitle: () => Promise.reject(new Error('banco fora')),
        });
        await expect(
            creator.createAndSettle(connection, record(), party, 'PIX', 'e1'),
        ).rejects.toBe(error);
    });

    it('título recusado não chama a baixa nem a exclusão', async () => {
        const error = new DomainError(ErrorCode.PRESET_INACTIVE, 'O preset está inativo');
        const { creator, entries, deletes } = setup({ createTitle: () => Promise.reject(error) });
        await expect(
            creator.createAndSettle(connection, record(), party, 'PIX', 'e1'),
        ).rejects.toBe(error);
        expect(entries.execute).not.toHaveBeenCalled();
        expect(deletes.execute).not.toHaveBeenCalled();
    });

    it('saída cria título a pagar com a descrição padrão "Pagamento pelo banco"', async () => {
        const { creator, titles, entries } = setup();
        await creator.createAndSettle(
            connection,
            record({ direction: 'OUT', description: '' }),
            party,
            'PIX',
            'e1',
        );
        expect(titles.execute.mock.calls[0][1]).toMatchObject({
            type: 'EXPENSE',
            description: 'Pagamento pelo banco',
        });
        expect(entries.execute.mock.calls[0][2]).toMatchObject({
            description: 'Pagamento conciliado pelo extrato',
        });
    });
});
