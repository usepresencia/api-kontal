import { Module } from '@nestjs/common';
import { GetCompanySubscriptionService } from '@/application/subscriptions/get-company-subscription.service.js';
import { SUBSCRIPTION_READER } from '@/domain/subscriptions/subscription-reader.interface.js';
import { FirestoreSubscriptionReader } from '@/infrastructure/subscriptions/firestore-subscription.reader.js';
import { SubscriptionController } from '@/presentation/subscriptions/subscription.controller.js';

@Module({
    controllers: [SubscriptionController],
    providers: [
        GetCompanySubscriptionService,
        { provide: SUBSCRIPTION_READER, useClass: FirestoreSubscriptionReader },
    ],
})
export class SubscriptionsModule {}
