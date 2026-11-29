import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { PendingSettlementsService } from '@/application/asaas/pending-settlements.service.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const resolveSchema = z.strictObject({
    action: z.discriminatedUnion('type', [
        z.strictObject({ type: z.literal('LINK'), accountId: z.uuid() }),
        z.strictObject({ type: z.literal('CREATE_DEFAULT') }),
    ]),
    scope: z.enum(['PRESET', 'PLAN']).default('PRESET'),
});

@Controller('company/integrations/asaas/pending')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class PendingSettlementsController {
    constructor(private readonly pending: PendingSettlementsService) {}

    @Get() list(@TenantId() companyId: string) {
        return this.pending.list(companyId);
    }

    @Get(':id/options') options(
        @TenantId() companyId: string,
        @Param('id', new ParseUUIDPipe()) id: string,
    ) {
        return this.pending.options(companyId, id);
    }

    @Post(':id/dismiss') @HttpCode(204) async dismiss(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
    ): Promise<void> {
        await this.pending.dismiss(companyId, user.userId, id);
    }

    @Post(':id/retry') @HttpCode(200) retry(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
    ) {
        return this.pending.retry(companyId, user.userId, id);
    }

    @Post(':id/resolve') @HttpCode(200) resolve(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
        @Body(new ZodValidationPipe(resolveSchema)) body: z.infer<typeof resolveSchema>,
    ) {
        return this.pending.resolve(companyId, user.userId, id, body.action, body.scope);
    }
}
