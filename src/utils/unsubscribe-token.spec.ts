import { describe, expect, it } from 'vitest';
import { signUnsubscribeToken, verifyUnsubscribeToken } from './unsubscribe-token.js';

const SECRET = 'a'.repeat(64);
const input = { partyId: 'party-1', companyId: 'company-1' };

describe('unsubscribe token', () => {
    it('devolve a contraparte e a empresa de um token válido', () => {
        expect(verifyUnsubscribeToken(signUnsubscribeToken(input, SECRET), SECRET)).toEqual(input);
    });
    it('recusa um token adulterado', () => {
        const [payload, signature] = signUnsubscribeToken(input, SECRET).split('.');
        const forged = Buffer.from(JSON.stringify({ p: 'party-2', c: 'company-1' })).toString(
            'base64url',
        );
        expect(verifyUnsubscribeToken(`${forged}.${signature}`, SECRET)).toBeNull();
        expect(
            verifyUnsubscribeToken(`${payload}.${'0'.repeat(signature.length)}`, SECRET),
        ).toBeNull();
    });
    it('recusa um token assinado com outra chave', () => {
        expect(
            verifyUnsubscribeToken(signUnsubscribeToken(input, SECRET), 'b'.repeat(64)),
        ).toBeNull();
    });
    it.each(['', 'sem-ponto', 'a.b.c', '.', 'AAAA.BBBB'])('recusa o lixo "%s"', garbage => {
        expect(verifyUnsubscribeToken(garbage, SECRET)).toBeNull();
    });
});
