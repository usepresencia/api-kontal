import { NotificationPreferencesService } from '@/application/notifications/notification-preferences.service.js';
import { z } from 'zod';
import { pageQuerySchema } from '@/presentation/common/page-query.schema.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';
import {
    Controller,
    Put,
    Body,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Patch,
    Query,
    UseGuards,
} from '@nestjs/common';
import { USER_PREFERENCE_TYPES } from '@/domain/notifications/notification-preference.interface.js';
import { NotificationsService } from '@/application/notifications/notifications.service.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import { TenantContext } from '@/infrastructure/auth/tenant-context.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';

const preferencesSchema = z.strictObject({
    preferences: z
        .array(
            z.strictObject({
                type: z.enum(USER_PREFERENCE_TYPES),
                inApp: z.boolean(),
                email: z.boolean(),
                whatsapp: z.boolean(),
            }),
        )
        .length(USER_PREFERENCE_TYPES.length)
        .refine(rows => new Set(rows.map(r => r.type)).size === rows.length, 'Tipos duplicados'),
});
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
    constructor(
        private readonly notifications: NotificationsService,
        private readonly preferences: NotificationPreferencesService,
    ) {}
    @Get('preferences') listPreferences(@TenantContext() ctx: ResolvedTenantCtx) {
        return this.preferences.list(ctx.userId);
    }
    @Put('preferences') @HttpCode(204) savePreferences(
        @TenantContext() ctx: ResolvedTenantCtx,
        @Body(new ZodValidationPipe(preferencesSchema)) body: z.infer<typeof preferencesSchema>,
    ) {
        return this.preferences.save(ctx.userId, body.preferences);
    }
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
