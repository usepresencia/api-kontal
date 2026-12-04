import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { ISubscriptionReader } from '@/domain/subscriptions/subscription-reader.interface.js';
import {
    KONTAL_PLANS,
    SUBSCRIPTION_STATUSES,
    type Subscription,
} from '@/domain/subscriptions/subscription.js';
import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';
import { productDoc } from '@/infrastructure/workspaces/workspace-paths.js';

const subscriptionSchema = z.object({
    plan: z.enum(KONTAL_PLANS),
    status: z.enum(SUBSCRIPTION_STATUSES),
});

/** Lê a assinatura do Kontal em `workspaces/{empresa}/products/kontal`, no Firestore. */
@Injectable()
export class FirestoreSubscriptionReader implements ISubscriptionReader {
    private readonly logger = new Logger(FirestoreSubscriptionReader.name);

    async findByCompany(companyId: string): Promise<Subscription | null> {
        const doc = await productDoc(firebaseFirestore(), companyId).get();
        const data = doc.data();
        if (!data || data['plan'] === undefined) return null;
        const parsed = subscriptionSchema.safeParse(data);
        if (!parsed.success) {
            this.logger.warn(`Assinatura da empresa ${companyId} com plano ou situação inválidos.`);
            return null;
        }
        return parsed.data;
    }
}
