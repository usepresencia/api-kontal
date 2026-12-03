import { Inject, Injectable } from '@nestjs/common';
import {
    type ISubscriptionReader,
    SUBSCRIPTION_READER,
} from '@/domain/subscriptions/subscription-reader.interface.js';
import type { Subscription } from '@/domain/subscriptions/subscription.js';

@Injectable()
export class GetCompanySubscriptionService {
    constructor(@Inject(SUBSCRIPTION_READER) private readonly subscriptions: ISubscriptionReader) {}

    execute(companyId: string): Promise<Subscription | null> {
        return this.subscriptions.findByCompany(companyId);
    }
}
