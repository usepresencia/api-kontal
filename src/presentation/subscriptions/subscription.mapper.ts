import type { Subscription } from '@/domain/subscriptions/subscription.js';

/** Resposta da assinatura; sem assinatura, plano e situação vêm nulos. */
export function toSubscriptionResponse(subscription: Subscription | null) {
    return { plan: subscription?.plan ?? null, status: subscription?.status ?? null };
}
