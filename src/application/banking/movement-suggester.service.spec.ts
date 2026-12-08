import { MovementSuggester } from './movement-suggester.service.js';

const title = (id: string, remaining: number, expiration: string) => ({
    id,
    remaining,
    expirationDate: new Date(`${expiration}T00:00:00Z`),
    description: `Título ${id}`,
});

function setup(
    options: {
        party?: { id: string; defaultPresetId: string | null } | null;
        titles?: ReturnType<typeof title>[];
        used?: Array<{ id: string; name: string }>;
        company?: Array<{ id: string; name: string }>;
        accounts?: Array<{ id: string; name: string; code: string }>;
    } = {},
) {
    const match = {
        findParty: vi
            .fn()
            .mockResolvedValue(
                options.party === undefined ? { id: 'p1', defaultPresetId: null } : options.party,
            ),
        openTitlesByDocument: vi.fn().mockResolvedValue(options.titles ?? []),
        presetsUsedBy: vi.fn().mockResolvedValue(options.used ?? []),
        activePresets: vi.fn().mockResolvedValue(options.company ?? []),
        transferAccounts: vi.fn().mockResolvedValue(options.accounts ?? []),
    };
    return { match, suggester: new MovementSuggester(match as never) };
}

describe('MovementSuggester', () => {
    it('ordena os títulos do pagador pela menor diferença de saldo e limita a 5', async () => {
        const titles = [
            title('longe', 90000, '2026-11-01'),
            title('perto', 10500, '2026-11-20'),
            title('exato-tarde', 10000, '2026-12-20'),
            title('exato-cedo', 10000, '2026-11-10'),
            title('t5', 20000, '2026-11-01'),
            title('t6', 30000, '2026-11-01'),
        ];
        const { suggester } = setup({ titles });
        const { titles: suggested } = await suggester.suggest({
            companyId: 'c1',
            document: '52998224725',
            amount: 10000,
            type: 'INCOME',
        });
        expect(suggested.map(item => item.id)).toEqual([
            'exato-cedo',
            'exato-tarde',
            'perto',
            't5',
            't6',
        ]);
        expect(suggested[0]).toEqual({
            id: 'exato-cedo',
            description: 'Título exato-cedo',
            remaining: 10000,
            expirationDate: '2026-11-10',
        });
    });

    it('põe primeiro os históricos do pagador e depois os da empresa, sem repetir', async () => {
        const { suggester } = setup({
            used: [{ id: 'h2', name: 'Mensalidade' }],
            company: [
                { id: 'h1', name: 'Vendas' },
                { id: 'h2', name: 'Mensalidade' },
                { id: 'h3', name: 'Serviços' },
            ],
        });
        const { presets } = await suggester.suggest({
            companyId: 'c1',
            document: '52998224725',
            amount: 100,
            type: 'INCOME',
        });
        expect(presets).toEqual([
            { id: 'h2', name: 'Mensalidade', usedByPayer: true },
            { id: 'h1', name: 'Vendas', usedByPayer: false },
            { id: 'h3', name: 'Serviços', usedByPayer: false },
        ]);
    });

    it('limita os históricos a 5', async () => {
        const company = Array.from({ length: 8 }, (_, i) => ({ id: `h${i}`, name: `H${i}` }));
        const { suggester } = setup({ company });
        expect(
            (
                await suggester.suggest({
                    companyId: 'c1',
                    document: '52998224725',
                    amount: 100,
                    type: 'INCOME',
                })
            ).presets,
        ).toHaveLength(5);
    });

    it('sem documento ou com pagador desconhecido, não sugere títulos nem consulta o histórico do pagador', async () => {
        const noDocument = setup({ company: [{ id: 'h1', name: 'Vendas' }] });
        const result = await noDocument.suggester.suggest({
            companyId: 'c1',
            document: null,
            amount: 100,
            type: 'INCOME',
        });
        expect(result.titles).toEqual([]);
        expect(result.presets).toEqual([{ id: 'h1', name: 'Vendas', usedByPayer: false }]);
        expect(noDocument.match.findParty).not.toHaveBeenCalled();
        const unknown = setup({ party: null, titles: [title('t', 1, '2026-11-01')] });
        expect(
            (
                await unknown.suggester.suggest({
                    companyId: 'c1',
                    document: '11144477735',
                    amount: 100,
                    type: 'INCOME',
                })
            ).titles,
        ).toEqual([]);
        expect(unknown.match.presetsUsedBy).not.toHaveBeenCalled();
    });

    it('para saída consulta o histórico e os títulos a pagar da contraparte', async () => {
        const { suggester, match } = setup({ titles: [title('t1', 100, '2026-11-01')] });
        await suggester.suggest({
            companyId: 'c1',
            document: '11222333000181',
            amount: 100,
            type: 'EXPENSE',
        });
        expect(match.findParty).toHaveBeenCalledWith('c1', '11222333000181', 'EXPENSE');
        expect(match.openTitlesByDocument).toHaveBeenCalledWith('c1', '11222333000181', 'EXPENSE');
        expect(match.presetsUsedBy).toHaveBeenCalledWith('c1', 'p1', 'EXPENSE');
        expect(match.activePresets).toHaveBeenCalledWith('c1', 'EXPENSE');
    });

    describe('transferência', () => {
        const connection = {
            id: 'i1',
            companyId: 'c1',
            provider: 'ASAAS' as const,
            cashAccountId: 'cash1',
            feeAccountId: null,
        };
        const account = (id: string, name: string, code: string) => ({ id, name, code });

        it('sugere contas de banco ou caixa primeiro, depois por código, até 5, sem consultar títulos', async () => {
            const { suggester, match } = setup({
                accounts: [
                    account('a1', 'Estoque', '1.1.3'),
                    account('a2', 'Banco Itaú', '1.1.2'),
                    account('a3', 'Imobilizado', '1.2.1'),
                    account('a4', 'Caixa pequeno', '1.1.1'),
                    account('a5', 'Adiantamentos', '1.1.4'),
                    account('a6', 'Veículos', '1.2.2'),
                ],
            });
            const result = await suggester.suggest({
                companyId: 'c1',
                document: null,
                amount: 100,
                type: 'EXPENSE',
                transferFor: connection,
            });
            expect(match.transferAccounts).toHaveBeenCalledWith('c1', 'cash1');
            expect(result.accounts.map(item => item.id)).toEqual(['a4', 'a2', 'a1', 'a5', 'a3']);
            expect(result.titles).toEqual([]);
            expect(match.findParty).not.toHaveBeenCalled();
        });

        it('fora de transferência não sugere contas', async () => {
            const { suggester, match } = setup();
            const result = await suggester.suggest({
                companyId: 'c1',
                document: null,
                amount: 100,
                type: 'INCOME',
            });
            expect(result.accounts).toEqual([]);
            expect(match.transferAccounts).not.toHaveBeenCalled();
        });
    });
});
