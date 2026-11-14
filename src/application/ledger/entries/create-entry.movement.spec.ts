import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import {
    bankRef,
    fakeClock,
    fakeEntryRead,
    fakeUow,
    presetFixture,
    titleFixture,
} from '@test/support/ledger-fakes.js';

const input = {
    billingAccountId: 'bank',
    principal: 30000,
    interest: 1000,
    paidAt: new Date('2026-10-10T00:00:00.000Z'),
    paymentMethod: 'PIX' as const,
};

function setup() {
    const { uow, tx } = fakeUow();
    const reads = fakeEntryRead();
    tx.titles.lock.mockResolvedValue(titleFixture());
    tx.presets.find.mockResolvedValue(presetFixture);
    tx.accounts.findRefs.mockResolvedValue([bankRef]);
    reads.find.mockResolvedValue({
        entry: {},
        titleDescription: 'Venda',
        billingAccountName: 'Banco',
    });
    const movements = { titleSettled: vi.fn().mockResolvedValue(undefined) };
    return {
        tx,
        movements,
        service: new CreateEntryService(uow, fakeClock, reads, movements as never),
    };
}

describe('CreateEntryService: aviso de movimentação', () => {
    it('avisa a baixa com o id do lançamento, o valor total pago e a data', async () => {
        const { service, movements, tx } = setup();
        await service.execute('c1', 't1', input);
        const [entry] = tx.entries.insert.mock.calls[0];
        expect(movements.titleSettled).toHaveBeenCalledWith('c1', 't1', {
            entryId: entry.id,
            amount: 310,
            paidAt: input.paidAt,
        });
    });

    it('não avisa quando a baixa falha', async () => {
        const { service, movements, tx } = setup();
        tx.titles.lock.mockRejectedValue(new Error('título não encontrado'));
        await expect(service.execute('c1', 't1', input)).rejects.toBeDefined();
        expect(movements.titleSettled).not.toHaveBeenCalled();
    });
});
