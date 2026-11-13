import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import type { z } from 'zod';
import { ReminderRulesService } from '@/application/reminders/reminder-rules.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';
import {
    createReminderRuleSchema,
    templatesQuerySchema,
    updateReminderRuleSchema,
} from './reminder-rule.schemas.js';

@Controller('company/reminder-rules')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class ReminderRulesController {
    constructor(private readonly rules: ReminderRulesService) {}

    @Get() list(@TenantId() companyId: string) {
        return this.rules.list(companyId);
    }

    @Get('templates') templates(
        @TenantId() companyId: string,
        @Query(new ZodValidationPipe(templatesQuerySchema))
        query: z.infer<typeof templatesQuerySchema>,
    ) {
        return this.rules.compatibleTemplates(companyId, query.timing);
    }

    @Post() create(
        @TenantId() companyId: string,
        @Body(new ZodValidationPipe(createReminderRuleSchema))
        body: z.infer<typeof createReminderRuleSchema>,
    ) {
        return this.rules.create(companyId, body);
    }

    @Patch(':id') update(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(updateReminderRuleSchema))
        body: z.infer<typeof updateReminderRuleSchema>,
    ) {
        return this.rules.update(companyId, id, body);
    }

    @Delete(':id') @HttpCode(204) remove(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.rules.remove(companyId, id);
    }
}
