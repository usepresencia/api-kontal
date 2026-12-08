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
import { BankMovementRegistrar } from '@/application/banking/bank-movement-registrar.service.js';
import { BankMovementsService } from '@/application/banking/bank-movements.service.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { PaymentMethod } from '@/domain/entities/entry.entity.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const paymentMethod = z.enum(Object.values(PaymentMethod) as [string, ...string[]]).optional();

const linkSchema = z.strictObject({ titleId: z.uuid(), paymentMethod });
const transferSchema = z.strictObject({ accountId: z.uuid() });
const createSchema = z.strictObject({
    partyId: z.uuid(),
    presetId: z.uuid(),
    paymentMethod,
});

@Controller('company/bank-movements')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class BankMovementsController {
    constructor(
        private readonly movements: BankMovementsService,
        private readonly registrar: BankMovementRegistrar,
    ) {}

    @Get() list(@TenantId() companyId: string) {
        return this.movements.list(companyId);
    }

    @Post(':id/ignore') @HttpCode(204) async ignore(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
    ): Promise<void> {
        await this.movements.ignore(companyId, user.userId, id);
    }

    @Post(':id/register-fee') @HttpCode(204) async registerFee(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
    ): Promise<void> {
        await this.registrar.registerFee(companyId, user.userId, id);
    }

    @Post(':id/register-transfer') @HttpCode(204) async registerTransfer(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
        @Body(new ZodValidationPipe(transferSchema)) body: z.infer<typeof transferSchema>,
    ): Promise<void> {
        await this.registrar.registerTransfer(companyId, user.userId, id, body.accountId);
    }

    @Post(':id/link-title') @HttpCode(200) async linkTitle(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
        @Body(new ZodValidationPipe(linkSchema)) body: z.infer<typeof linkSchema>,
    ): Promise<void> {
        await this.movements.linkTitle(companyId, user.userId, id, body.titleId, {
            paymentMethod: body.paymentMethod as PaymentMethod | undefined,
        });
    }

    @Post(':id/create-title') @HttpCode(200) async createTitle(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Param('id', new ParseUUIDPipe()) id: string,
        @Body(new ZodValidationPipe(createSchema)) body: z.infer<typeof createSchema>,
    ): Promise<void> {
        await this.movements.createTitle(companyId, user.userId, id, {
            ...body,
            paymentMethod: body.paymentMethod as PaymentMethod | undefined,
        });
    }
}
