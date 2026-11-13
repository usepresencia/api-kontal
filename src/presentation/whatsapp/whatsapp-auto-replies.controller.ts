import { Body, Controller, Get, HttpCode, Param, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { WhatsAppAutoRepliesService } from '@/application/whatsapp/whatsapp-auto-replies.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const kindSchema = z.enum(['ACCEPTED', 'REFUSED']);
const bodySchema = z.strictObject({ text: z.string().max(2000), button: z.string().max(100) });

@Controller('company/whatsapp/auto-replies')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class WhatsAppAutoRepliesController {
    constructor(private readonly replies: WhatsAppAutoRepliesService) {}

    @Get() list(@TenantId() companyId: string) {
        return this.replies.list(companyId);
    }

    @Put(':kind') @HttpCode(204) async save(
        @TenantId() companyId: string,
        @Param('kind', new ZodValidationPipe(kindSchema)) kind: z.infer<typeof kindSchema>,
        @Body(new ZodValidationPipe(bodySchema)) body: z.infer<typeof bodySchema>,
    ) {
        await this.replies.save(companyId, kind, body);
    }
}
