import { toSubscriptionResponse } from '@/presentation/subscriptions/subscription.mapper.js';

describe('toSubscriptionResponse', () => {
    it('devolve o plano e a situação da assinatura', () => {
        expect(toSubscriptionResponse({ plan: 'team', status: 'trial' })).toEqual({
            plan: 'team',
            status: 'trial',
        });
    });

    it('devolve nulos sem assinatura', () => {
        expect(toSubscriptionResponse(null)).toEqual({ plan: null, status: null });
    });
});
