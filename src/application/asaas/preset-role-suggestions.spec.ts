import { suggestRoleAccounts, type PlanAccount } from './preset-role-suggestions.js';

const account = (overrides: Partial<PlanAccount> & { id: string }): PlanAccount => ({
    name: 'Conta',
    code: '3.1.01',
    accountType: 'ANALYTIC',
    nature: 'REVENUE',
    isActive: true,
    ...overrides,
});

describe('suggestRoleAccounts', () => {
    it('só aceita contas analíticas, ativas e da natureza do papel', () => {
        const result = suggestRoleAccounts({
            role: 'interestIncome',
            accounts: [
                account({ id: 'ok', name: 'Receita diversa' }),
                account({ id: 'sintetica', accountType: 'SYNTHETIC' }),
                account({ id: 'inativa', isActive: false }),
                account({ id: 'despesa', nature: 'EXPENSE' }),
            ],
            otherPresets: [],
        });
        expect(result.candidates.map(item => item.accountId)).toEqual(['ok']);
    });

    it('nome parecido com o papel vem primeiro, mesmo sem acento ou com maiúsculas', () => {
        const result = suggestRoleAccounts({
            role: 'interestIncome',
            accounts: [
                account({ id: 'a', name: 'Receita diversa', code: '3.1.01' }),
                account({ id: 'b', name: 'JUROS Recebidos', code: '3.1.05' }),
                account({ id: 'c', name: 'Multas e mora', code: '3.1.09' }),
            ],
            otherPresets: [],
        });
        expect(result.candidates.map(item => item.accountId)).toEqual(['b', 'c', 'a']);
        expect(result.candidates[0].score).toBeGreaterThan(result.candidates[2].score);
    });

    it('desconto concedido procura despesa de desconto', () => {
        const result = suggestRoleAccounts({
            role: 'discountGranted',
            accounts: [
                account({ id: 'd', name: 'Descontos concedidos', nature: 'EXPENSE' }),
                account({ id: 'e', name: 'Juros recebidos', nature: 'REVENUE' }),
            ],
            otherPresets: [],
        });
        expect(result.candidates.map(item => item.accountId)).toEqual(['d']);
    });

    it('copia o vínculo de outro histórico padrão do plano que já tem o papel', () => {
        const result = suggestRoleAccounts({
            role: 'interestIncome',
            accounts: [account({ id: 'juros', name: 'Juros recebidos' })],
            otherPresets: [
                { id: 'p1', name: 'Sem papel', accountId: null },
                { id: 'p2', name: 'Vendas', accountId: 'juros' },
            ],
        });
        expect(result.copiedFrom).toEqual({
            presetId: 'p2',
            presetName: 'Vendas',
            accountId: 'juros',
        });
    });

    it('não copia vínculo para uma conta que deixou de servir', () => {
        const result = suggestRoleAccounts({
            role: 'interestIncome',
            accounts: [account({ id: 'velha', isActive: false })],
            otherPresets: [{ id: 'p2', name: 'Vendas', accountId: 'velha' }],
        });
        expect(result.copiedFrom).toBeNull();
        expect(result.candidates).toEqual([]);
    });
});
