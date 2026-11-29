import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ChargeService } from '@/application/asaas/charge.service.js';
import { WRITE_ROLES } from '@/domain/auth/permissions.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const createSchema = z.strictObject({
    methods: z
        .array(z.enum(['PIX', 'BOLETO', 'CREDIT_CARD']))
        .min(1)
        .max(3)
        .optional(),
});

@Controller('titles/:id/charge')
@UseGuards(TenantIsolationGuard)
export class ChargesController {
    constructor(private readonly charges: ChargeService) {}

    @Get() async get(@TenantId() companyId: string, @Param('id', new ParseUUIDPipe()) id: string) {
        return { charge: await this.charges.get(companyId, id) };
    }

    @Post()
    @UseGuards(RolesGuard)
    @Roles(...WRITE_ROLES)
    create(
        @TenantId() companyId: string,
        @Param('id', new ParseUUIDPipe()) id: string,
        @Body(new ZodValidationPipe(createSchema)) body: z.infer<typeof createSchema>,
    ) {
        return this.charges.create(companyId, id, body);
    }

    @Delete()
    @HttpCode(204)
    @UseGuards(RolesGuard)
    @Roles(...WRITE_ROLES)
    async cancel(
        @TenantId() companyId: string,
        @Param('id', new ParseUUIDPipe()) id: string,
    ): Promise<void> {
        await this.charges.cancel(companyId, id);
    }
}
