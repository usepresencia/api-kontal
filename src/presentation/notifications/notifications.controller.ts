import { z } from 'zod';
import { pageQuerySchema } from '@/presentation/common/page-query.schema.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';
import {
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Patch,
    Query,
    UseGuards,
} from '@nestjs/common';
import { NotificationsService } from '@/application/notifications/notifications.service.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import { TenantContext } from '@/infrastructure/auth/tenant-context.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';

const notificationsQuerySchema = pageQuerySchema.extend({
    unreadOnly: z
        .enum(['true', 'false'])
        .default('false')
        .transform(value => value === 'true'),
});
type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

@Controller('notifications')
@UseGuards(TenantIsolationGuard)
export class NotificationsController {
    constructor(private readonly notifications: NotificationsService) {}
    @Get()
    list(
        @TenantContext() ctx: ResolvedTenantCtx,
        @Query(new ZodValidationPipe(notificationsQuerySchema)) query: NotificationsQuery,
    ) {
        return this.notifications.list(
            ctx.userId,
            ctx.companyId,
            { page: query.page, pageSize: query.pageSize },
            { unreadOnly: query.unreadOnly },
        );
    }
    @Patch('read-all')
    @HttpCode(204)
    markAllRead(@TenantContext() ctx: ResolvedTenantCtx) {
        return this.notifications.markAllRead(ctx.userId, ctx.companyId);
    }
    @Patch(':id/read')
    @HttpCode(204)
    markRead(@TenantContext() ctx: ResolvedTenantCtx, @Param('id', ParseUUIDPipe) id: string) {
        return this.notifications.markRead(ctx.userId, ctx.companyId, id);
    }
}
