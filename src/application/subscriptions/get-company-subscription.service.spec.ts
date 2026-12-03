import { GetCompanySubscriptionService } from '@/application/subscriptions/get-company-subscription.service.js';
import type { Subscription } from '@/domain/subscriptions/subscription.js';

const COMPANY = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';

describe('GetCompanySubscriptionService', () => {
    it('devolve a assinatura da empresa', async () => {
        const subscription: Subscription = { plan: 'business', status: 'active' };
        const findByCompany = vi.fn().mockResolvedValue(subscription);
        const service = new GetCompanySubscriptionService({ findByCompany });
        await expect(service.execute(COMPANY)).resolves.toBe(subscription);
        expect(findByCompany).toHaveBeenCalledWith(COMPANY);
    });

    it('devolve null quando a empresa não tem assinatura', async () => {
        const service = new GetCompanySubscriptionService({
            findByCompany: vi.fn().mockResolvedValue(null),
        });
        await expect(service.execute(COMPANY)).resolves.toBeNull();
    });
});
