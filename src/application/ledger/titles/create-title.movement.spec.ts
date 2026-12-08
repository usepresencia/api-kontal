import { CreateTitleService } from '@/application/ledger/titles/create-title.service.js';
import { PresetEntity } from '@/domain/entities/preset.entity.js';
import { fakeClock, fakeUow, partyFixture, presetFixture } from '@test/support/ledger-fakes.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const input = {
    partyId: partyFixture.id,
    presetId: 'pr1',
    type: 'EXPENSE' as const,
    description: 'Aluguel',
    amount: 480000,
    expirationDate: day('2026-12-01'),
};

function setup(preset = presetFixture) {
    const { uow, tx } = fakeUow();
    tx.presets.find.mockResolvedValue(preset);
    const movements = { titleCreated: vi.fn().mockResolvedValue(undefined) };
    return { tx, movements, service: new CreateTitleService(uow, fakeClock, movements as never) };
}

describe('CreateTitleService: aviso de movimentação', () => {
    it('avisa depois de criar o título, com o id dele', async () => {
        const { service, movements } = setup();
        const view = await service.execute('c1', input);
        expect(movements.titleCreated).toHaveBeenCalledWith('c1', view.title.id);
    });

    it('com notifyParty falso, cria o título sem avisar', async () => {
        const { service, movements } = setup();
        await service.execute('c1', { ...input, notifyParty: false });
        expect(movements.titleCreated).not.toHaveBeenCalled();
    });

    it('não avisa quando a criação falha', async () => {
        const { service, movements, tx } = setup();
        tx.presets.find.mockResolvedValue(null);
        await expect(service.execute('c1', input)).rejects.toBeDefined();
        expect(movements.titleCreated).not.toHaveBeenCalled();
    });

    it('não avisa título de implantação, que não é uma operação nova', async () => {
        const withOpening = PresetEntity.create({
            id: 'pr3',
            billingPlanId: 'p1',
            name: 'Com saldos iniciais',
            accounts: { receivable: 'ar', payable: 'ap', openingBalance: 'open' },
        });
        const { service, movements } = setup(withOpening);
        await service.execute('c1', {
            ...input,
            presetId: 'pr3',
            type: 'INCOME',
            issueDate: day('2026-01-10'),
            isOpening: true,
            openingDate: day('2026-10-01'),
            settledAmount: 40000,
        });
        expect(movements.titleCreated).not.toHaveBeenCalled();
    });

    it('funciona sem o notificador, como nos testes antigos', async () => {
        const { uow, tx } = fakeUow();
        tx.presets.find.mockResolvedValue(presetFixture);
        await expect(
            new CreateTitleService(uow, fakeClock).execute('c1', input),
        ).resolves.toBeDefined();
    });
});
