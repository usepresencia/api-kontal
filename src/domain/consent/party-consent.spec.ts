import { describe, expect, it } from 'vitest';
import { canReceive } from './party-consent.js';

describe('canReceive', () => {
    it('e-mail é presumido: sem registro ou aceito, pode receber', () => {
        expect(canReceive('EMAIL', null)).toBe(true);
        expect(canReceive('EMAIL', 'ACCEPTED')).toBe(true);
    });
    it('e-mail descadastrado não recebe', () => {
        expect(canReceive('EMAIL', 'OPTED_OUT')).toBe(false);
    });
    it.each([null, 'UNKNOWN', 'PENDING', 'REFUSED', 'OPTED_OUT'] as const)(
        'WhatsApp com %s não recebe',
        status => {
            expect(canReceive('WHATSAPP', status)).toBe(false);
        },
    );
    it('WhatsApp aceito recebe', () => {
        expect(canReceive('WHATSAPP', 'ACCEPTED')).toBe(true);
    });
});
