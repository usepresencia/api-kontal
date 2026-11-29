import { EVENT_MAX_ATTEMPTS, isDueForRetry } from './event-retry.js';

const now = new Date('2026-11-14T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe('isDueForRetry', () => {
    it('evento novo, sem tentativa, vale já', () => {
        expect(isDueForRetry(0, null, now)).toBe(true);
    });

    it('espera mais a cada tentativa: 1, 2, 4... minutos', () => {
        expect(isDueForRetry(1, minutesAgo(0.5), now)).toBe(false);
        expect(isDueForRetry(1, minutesAgo(1), now)).toBe(true);
        expect(isDueForRetry(3, minutesAgo(3), now)).toBe(false);
        expect(isDueForRetry(3, minutesAgo(4), now)).toBe(true);
    });

    it('desiste depois do máximo de tentativas', () => {
        expect(isDueForRetry(EVENT_MAX_ATTEMPTS, minutesAgo(10_000), now)).toBe(false);
    });

    it('uma instabilidade de algumas horas ainda é recuperada pelas tentativas', () => {
        // soma das esperas até a última tentativa: 1+2+4+8+16+32+64 minutos ≈ 2 horas
        expect(EVENT_MAX_ATTEMPTS).toBeGreaterThanOrEqual(8);
    });
});
