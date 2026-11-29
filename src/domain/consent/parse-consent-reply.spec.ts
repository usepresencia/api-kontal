import { describe, expect, it } from 'vitest';
import { parseConsentReply } from './parse-consent-reply.js';

describe('parseConsentReply', () => {
    it.each([
        ['consent:accept', 'ACCEPT'],
        ['consent:refuse', 'REFUSE'],
        ['consent:revoke', 'REVOKE'],
        ['consent:resume', 'RESUME'],
    ])('o botão %s vira %s', (id, expected) => {
        expect(parseConsentReply(id)).toBe(expected);
    });

    it.each([
        undefined,
        '',
        'parar',
        'PARAR',
        'Aceito',
        'consent:other',
        ' consent:accept',
        'kontal:t1:0',
    ])('não reconhece texto livre nem ids estranhos: %j', value => {
        expect(parseConsentReply(value)).toBeNull();
    });
});
