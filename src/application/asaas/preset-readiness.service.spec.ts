import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import { PresetReadinessService } from './preset-readiness.service.js';

const view = (id: string, name: string, isActive: boolean, interestIncome: string | null) => ({
    preset: { id, name, isActive, accounts: { interestIncome } },
});

function setup(items: ReturnType<typeof view>[], inUse: string[]) {
    const presets = {
        list: vi.fn(async () => ({ items, total: items.length, page: 1, pageSize: 100 })),
        isInUse: vi.fn(async (id: string) => inUse.includes(id)),
    } as unknown as IPresetRepository;
    return new PresetReadinessService(presets);
}

describe('PresetReadinessService.check', () => {
    it('lista os históricos padrão ativos, em uso e sem a conta de juros recebidos', async () => {
        const service = setup(
            [
                view('p1', 'Vendas', true, null),
                view('p2', 'Serviços', true, 'conta'),
                view('p3', 'Sem uso', true, null),
                view('p4', 'Inativo', false, null),
            ],
            ['p1', 'p2', 'p4'],
        );
        await expect(service.check('c1')).resolves.toEqual([
            { presetId: 'p1', name: 'Vendas', missingRoles: ['interestIncome'] },
        ]);
    });

    it('tudo certo devolve lista vazia', async () => {
        await expect(
            setup([view('p2', 'Serviços', true, 'conta')], ['p2']).check('c1'),
        ).resolves.toEqual([]);
    });
});
