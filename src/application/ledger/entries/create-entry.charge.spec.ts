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
    paidAt: new Date('2026-10-10T00:00:00.000Z'),
    paymentMethod: 'PIX' as const,
};

function setup() {
    const { uow, tx } = fakeUow();
    const reads = fakeEntryRead();
    tx.titles.lock.mockResolvedValue(titleFixture());
    tx.presets.find.mockResolvedValue(presetFixture);
    tx.accounts.findRefs.mockResolvedValue([bankRef]);
    reads.find.mockResolvedValue({ entry: {}, titleDescription: 'Venda', billingAccountName: 'B' });
    const charges = { afterManualSettlement: vi.fn().mockResolvedValue(undefined) };
    return {
        tx,
        charges,
        service: new CreateEntryService(uow, fakeClock, reads, undefined, charges as never),
    };
}

describe('CreateEntryService: cobrança', () => {
    it('baixa manual avisa a cobrança, com o saldo que sobrou', async () => {
        const { service, charges } = setup();
        await service.execute('c1', 't1', input);
        expect(charges.afterManualSettlement).toHaveBeenCalledWith('c1', 't1', expect.any(Number));
    });

    it('baixa vinda do Asaas não mexe na cobrança', async () => {
        const { service, charges } = setup();
        await service.execute('c1', 't1', { ...input, source: 'ASAAS' });
        expect(charges.afterManualSettlement).not.toHaveBeenCalled();
    });

    it('não avisa a cobrança quando a baixa falha', async () => {
        const { service, charges, tx } = setup();
        tx.titles.lock.mockRejectedValue(new Error('não achou'));
        await expect(service.execute('c1', 't1', input)).rejects.toBeDefined();
        expect(charges.afterManualSettlement).not.toHaveBeenCalled();
    });
});
