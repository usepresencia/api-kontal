/** `trial` é o plano das empresas que não vieram do fluxo de pagamento. */
export const KONTAL_PLANS = ['trial', 'free', 'pro', 'team', 'business'] as const;
export type KontalPlan = (typeof KONTAL_PLANS)[number];

export const SUBSCRIPTION_STATUSES = [
    'trial',
    'active',
    'past_due',
    'canceled',
    'expired',
    'blocked',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** Assinatura do Kontal de uma empresa. */
export interface Subscription {
    plan: KontalPlan;
    status: SubscriptionStatus;
}
