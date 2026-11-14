import { DeleteTitleService } from '@/application/ledger/titles/delete-title.service.js';
import { creationLines } from '@/domain/ledger/posting.policy.js';
import { fakeClock, fakeUow, journalFixture, titleFixture } from '@test/support/ledger-fakes.js';

function setup() {
    const { uow, tx } = fakeUow();
    tx.titles.lock.mockResolvedValue(titleFixture());
    tx.titles.countEntries.mockResolvedValue(0);
    tx.journal.find.mockResolvedValue(
        journalFixture(
            'TITLE_CREATION',
            't1',
            creationLines(
                { type: 'INCOME', controlAccountId: 'ar', resultAccountId: 'rev' },
                100000,
                'Venda',
            ),
            new Date('2026-10-01T00:00:00.000Z'),
        ),
    );
    const charges = {
        beforeTitleDeleted: vi.fn().mockResolvedValue({ asaasPaymentId: 'pay_1' }),
        afterTitleDeleted: vi.fn().mockResolvedValue(undefined),
    };
    return { tx, charges, service: new DeleteTitleService(uow, fakeClock, charges as never) };
}

describe('DeleteTitleService: cobrança', () => {
    it('captura a cobrança antes e cancela no Asaas depois de excluir', async () => {
        const { service, charges } = setup();
        await service.execute('c1', 't1');
        expect(charges.beforeTitleDeleted).toHaveBeenCalledWith('c1', 't1');
        expect(charges.afterTitleDeleted).toHaveBeenCalledWith('c1', { asaasPaymentId: 'pay_1' });
    });

    it('não cancela a cobrança quando a exclusão é bloqueada', async () => {
        const { service, charges, tx } = setup();
        tx.titles.countEntries.mockResolvedValue(1);
        await expect(service.execute('c1', 't1')).rejects.toBeDefined();
        expect(charges.afterTitleDeleted).not.toHaveBeenCalled();
    });
});
