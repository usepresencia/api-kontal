import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { ISubscriptionReader } from '@/domain/subscriptions/subscription-reader.interface.js';
import {
    KONTAL_PLANS,
    SUBSCRIPTION_STATUSES,
    type Subscription,
} from '@/domain/subscriptions/subscription.js';
import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';

const COLLECTION = 'subscriptions';
const PRODUCT = 'kontal';

const subscriptionSchema = z.object({
    plan: z.enum(KONTAL_PLANS),
    status: z.enum(SUBSCRIPTION_STATUSES),
});

/** Lê a assinatura do Kontal da coleção `subscriptions` do Firestore. */
@Injectable()
export class FirestoreSubscriptionReader implements ISubscriptionReader {
    private readonly logger = new Logger(FirestoreSubscriptionReader.name);

    async findByCompany(companyId: string): Promise<Subscription | null> {
        const snapshot = await firebaseFirestore()
            .collection(COLLECTION)
            .where('product', '==', PRODUCT)
            .where('companyId', '==', companyId)
            .limit(1)
            .get();
        const doc = snapshot.docs[0];
        if (!doc) return null;
        const parsed = subscriptionSchema.safeParse(doc.data());
        if (!parsed.success) {
            this.logger.warn(`Assinatura ${doc.id} com plano ou situação inválidos.`);
            return null;
        }
        return parsed.data;
    }
}
