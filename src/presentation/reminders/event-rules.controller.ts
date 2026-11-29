import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Patch,
    Query,
    UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { EventRulesService } from '@/application/reminders/event-rules.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const patchSchema = z.strictObject({
    isActive: z.boolean().optional(),
    templateId: z.string().min(1).max(100).nullable().optional(),
});
const templatesQuerySchema = z.object({ event: z.enum(['CREATED', 'SETTLED']) });

@Controller('company/event-rules')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class EventRulesController {
    constructor(private readonly rules: EventRulesService) {}

    @Get() list(@TenantId() companyId: string) {
        return this.rules.list(companyId);
    }

    @Get('templates') templates(
        @TenantId() companyId: string,
        @Query(new ZodValidationPipe(templatesQuerySchema))
        query: z.infer<typeof templatesQuerySchema>,
    ) {
        return this.rules.compatibleTemplates(companyId, query.event);
    }

    @Patch(':id') update(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(patchSchema)) body: z.infer<typeof patchSchema>,
    ) {
        return this.rules.update(companyId, id, body);
    }
}
