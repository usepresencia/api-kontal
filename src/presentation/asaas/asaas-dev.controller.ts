import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AsaasDevSimulationService } from '@/application/asaas/asaas-dev-simulation.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const money = z.number().min(0).max(1_000_000);
const simulateSchema = z.strictObject({
    interestValue: money.optional(),
    fineValue: money.optional(),
    discountValue: money.optional(),
    billingType: z.enum(['PIX', 'BOLETO', 'CREDIT_CARD']).optional(),
});

/** Simulação de pagamento do Asaas; responde 404 fora do modo simulado. */
@Controller('company/integrations/asaas/dev')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class AsaasDevController {
    constructor(private readonly simulation: AsaasDevSimulationService) {}

    @Post('titles/:id/simulate-payment') @HttpCode(200) simulate(
        @TenantId() companyId: string,
        @Param('id', new ParseUUIDPipe()) titleId: string,
        @Body(new ZodValidationPipe(simulateSchema)) body: z.infer<typeof simulateSchema>,
    ) {
        return this.simulation.simulate(companyId, titleId, body);
    }
}
