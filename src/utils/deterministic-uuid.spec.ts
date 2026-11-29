import { describe, expect, it } from 'vitest';
import { deterministicUuid } from './deterministic-uuid.js';

describe('deterministicUuid', () => {
    it('devolve sempre o mesmo UUID para a mesma semente', () => {
        expect(deterministicUuid('t1:BEFORE:3:u1')).toBe(deterministicUuid('t1:BEFORE:3:u1'));
    });
    it('muda quando a semente muda', () => {
        expect(deterministicUuid('t1:BEFORE:3:u1')).not.toBe(deterministicUuid('t1:BEFORE:3:u2'));
    });
    it('tem o formato de um UUID versão 5', () => {
        expect(deterministicUuid('x')).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
    });
});
