import { mergePartyKinds, partyNoun } from './party-kind.js';

describe('partyNoun', () => {
    it.each([
        ['CLIENT', 'cliente'],
        ['SUPPLIER', 'fornecedor'],
        ['BOTH', 'cliente ou fornecedor'],
    ] as const)('%s vira "%s"', (kind, noun) => {
        expect(partyNoun(kind)).toBe(noun);
    });
});

describe('mergePartyKinds', () => {
    it('só clientes ou só fornecedores mantêm o papel; papéis diferentes viram os dois', () => {
        expect(mergePartyKinds(['CLIENT', 'CLIENT'])).toBe('CLIENT');
        expect(mergePartyKinds(['SUPPLIER'])).toBe('SUPPLIER');
        expect(mergePartyKinds(['CLIENT', 'SUPPLIER'])).toBe('BOTH');
        expect(mergePartyKinds(['BOTH'])).toBe('BOTH');
    });
    it('sem cadastro não há papel', () => {
        expect(mergePartyKinds([])).toBeNull();
    });
});
