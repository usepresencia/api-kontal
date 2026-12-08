import { Body, Controller, Delete, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PresetReadinessService } from '@/application/asaas/preset-readiness.service.js';
import { AsaasIntegrationService } from '@/application/asaas/asaas-integration.service.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const methods = z
    .array(z.enum(['PIX', 'BOLETO', 'CREDIT_CARD']))
    .min(1)
    .max(3)
    .refine(list => new Set(list).size === list.length, 'Meios duplicados');
const connectSchema = z.strictObject({
    apiKey: z.string().trim().min(10).max(300),
    environment: z.enum(['SANDBOX', 'PRODUCTION']),
    methods,
    chargeByDefault: z.boolean(),
    cashAccountId: z.uuid(),
});
const updateSchema = z
    .strictObject({
        methods: methods.optional(),
        chargeByDefault: z.boolean().optional(),
        cashAccountId: z.uuid().optional(),
        feeAccountId: z.uuid().nullable().optional(),
    })
    .refine(body => Object.keys(body).length > 0, 'Nada para alterar');

@Controller('company/integrations/asaas')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class AsaasIntegrationController {
    constructor(
        private readonly integration: AsaasIntegrationService,
        private readonly readiness: PresetReadinessService,
    ) {}

    @Get('readiness') checkReadiness(@TenantId() companyId: string) {
        return this.readiness.check(companyId);
    }

    @Get() async get(@TenantId() companyId: string) {
        return { integration: await this.integration.get(companyId) };
    }

    @Post() @HttpCode(200) connect(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Body(new ZodValidationPipe(connectSchema)) body: z.infer<typeof connectSchema>,
    ) {
        return this.integration.connect(companyId, user.email, body);
    }

    @Patch() update(
        @TenantId() companyId: string,
        @Body(new ZodValidationPipe(updateSchema)) body: z.infer<typeof updateSchema>,
    ) {
        return this.integration.update(companyId, body);
    }

    @Post('test') @HttpCode(200) test(@TenantId() companyId: string) {
        return this.integration.testConnection(companyId);
    }

    @Post('webhook/reconnect') @HttpCode(200) reconnect(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
    ) {
        return this.integration.reconnectWebhook(companyId, user.email);
    }

    @Delete() @HttpCode(204) async disconnect(@TenantId() companyId: string) {
        await this.integration.disconnect(companyId);
    }
}
