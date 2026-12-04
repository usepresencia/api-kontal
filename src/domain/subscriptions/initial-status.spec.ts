import { initialStatus } from '@/domain/subscriptions/initial-status.js';

describe('initialStatus', () => {
    it('o plano trial nasce em teste', () => {
        expect(initialStatus('trial')).toBe('trial');
    });

    it.each(['free', 'pro', 'team', 'business'] as const)('o plano %s nasce em dia', plan => {
        expect(initialStatus(plan)).toBe('active');
    });
});
