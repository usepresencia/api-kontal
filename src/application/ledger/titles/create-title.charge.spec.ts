import { CreateTitleService } from '@/application/ledger/titles/create-title.service.js';
import { fakeClock, fakeUow, partyFixture, presetFixture } from '@test/support/ledger-fakes.js';

const input = {
    partyId: partyFixture.id,
    presetId: 'pr1',
    type: 'INCOME' as const,
    description: 'Mensalidade',
    amount: 15000,
    expirationDate: new Date('2026-12-01T00:00:00.000Z'),
};

function setup() {
    const { uow, tx } = fakeUow();
    tx.presets.find.mockResolvedValue(presetFixture);
    const charges = { afterTitleCreated: vi.fn().mockResolvedValue(undefined) };
    return {
        tx,
        charges,
        service: new CreateTitleService(uow, fakeClock, undefined, charges as never),
    };
}

describe('CreateTitleService: cobrança', () => {
    it('pede a cobrança depois de criar o título, com o pedido do formulário', async () => {
        const { service, charges } = setup();
        const view = await service.execute('c1', {
            ...input,
            charge: { enabled: true, methods: ['PIX'] },
        });
        expect(charges.afterTitleCreated).toHaveBeenCalledWith('c1', view.title.id, 'INCOME', {
            enabled: true,
            methods: ['PIX'],
        });
    });

    it('devolve o motivo quando a cobrança pedida não saiu, sem desfazer o título', async () => {
        const { service, charges } = setup();
        charges.afterTitleCreated.mockResolvedValue('A contraparte precisa de CPF ou CNPJ.');
        const view = await service.execute('c1', { ...input, charge: { enabled: true } });
        expect(view.title.id).toBeDefined();
        expect(view.chargeWarning).toBe('A contraparte precisa de CPF ou CNPJ.');
    });

    it('sem aviso quando a cobrança saiu ou não foi pedida', async () => {
        const { service } = setup();
        const view = await service.execute('c1', input);
        expect(view.chargeWarning).toBeUndefined();
    });

    it('não pede cobrança quando a criação falha', async () => {
        const { service, charges, tx } = setup();
        tx.presets.find.mockResolvedValue(null);
        await expect(service.execute('c1', input)).rejects.toBeDefined();
        expect(charges.afterTitleCreated).not.toHaveBeenCalled();
    });
});
