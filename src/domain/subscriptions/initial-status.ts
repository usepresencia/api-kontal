import type { KontalPlan, SubscriptionStatus } from '@/domain/subscriptions/subscription.js';

/** Situação com que a assinatura nasce: em teste no plano `trial`, em dia nos demais. */
export function initialStatus(plan: KontalPlan): SubscriptionStatus {
    return plan === 'trial' ? 'trial' : 'active';
}
