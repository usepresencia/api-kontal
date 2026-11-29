import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ListReminderDeliveriesService } from '@/application/reminders/list-reminder-deliveries.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { pageQuerySchema } from '@/presentation/common/page-query.schema.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const querySchema = pageQuerySchema.extend({
    status: z.enum(['SENT', 'SCHEDULED', 'CANCELLED', 'NO_CHANNEL', 'FAILED']).optional(),
});

@Controller('company/reminder-deliveries')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class ReminderDeliveriesController {
    constructor(private readonly deliveries: ListReminderDeliveriesService) {}

    @Get() list(
        @TenantId() companyId: string,
        @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
    ) {
        return this.deliveries.list(companyId, query.status ?? null, {
            page: query.page,
            pageSize: query.pageSize,
        });
    }
}
