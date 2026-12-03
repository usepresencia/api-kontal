import { Controller, Get, UseGuards } from '@nestjs/common';
import { GetCompanySubscriptionService } from '@/application/subscriptions/get-company-subscription.service.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { toSubscriptionResponse } from '@/presentation/subscriptions/subscription.mapper.js';

/** Assinatura do Kontal da empresa corrente, definida por `X-Tenant-Id`. */
@Controller('company/subscription')
@UseGuards(TenantIsolationGuard)
export class SubscriptionController {
    constructor(private readonly getSubscription: GetCompanySubscriptionService) {}

    @Get()
    async get(@TenantId() companyId: string) {
        return toSubscriptionResponse(await this.getSubscription.execute(companyId));
    }
}
