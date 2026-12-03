import type { Subscription } from '@/domain/subscriptions/subscription.js';

export const SUBSCRIPTION_READER = Symbol('ISubscriptionReader');

export interface ISubscriptionReader {
    /** Assinatura do Kontal da empresa, ou `null` quando não há. */
    findByCompany(companyId: string): Promise<Subscription | null>;
}
