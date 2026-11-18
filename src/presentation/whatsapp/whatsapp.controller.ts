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
import { WhatsAppEvolutionService } from '@/application/whatsapp/whatsapp-evolution.service.js';
import { WhatsAppMetaService } from '@/application/whatsapp/whatsapp-meta.service.js';
import { WhatsAppOptionsService } from '@/application/whatsapp/whatsapp-options.service.js';
import { WhatsAppService } from '@/application/whatsapp/whatsapp.service.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const metaSchema = z.strictObject({
    connectionId: z.uuid(),
    state: z.string().regex(/^[a-f0-9]{64}$/),
    code: z.string().min(1).max(4096),
    phoneNumberId: z.string().regex(/^\d{5,30}$/),
    wabaId: z.string().regex(/^\d{5,30}$/),
});
@Controller('company/whatsapp')
@UseGuards(TenantIsolationGuard, RolesGuard)
export class WhatsAppController {
    constructor(
        private readonly whatsapp: WhatsAppService,
        private readonly evolution: WhatsAppEvolutionService,
        private readonly metaConnection: WhatsAppMetaService,
        private readonly providerOptions: WhatsAppOptionsService,
    ) {}
    @Get() list(@TenantId() companyId: string) {
        return this.whatsapp.list(companyId);
    }
    @Get('options') options() {
        return this.providerOptions.options();
    }
    @Post('evolution/start')
    @Roles('OWNER')
    @HttpCode(200)
    start(@TenantId() companyId: string) {
        return this.evolution.startEvolution(companyId);
    }
    @Post(':id/qrcode')
    @Roles('OWNER')
    @HttpCode(200)
    qr(@TenantId() companyId: string, @Param('id', ParseUUIDPipe) id: string) {
        return this.evolution.qr(companyId, id);
    }
    @Post('meta/authorize')
    @Roles('OWNER')
    @HttpCode(200)
    authorize(@TenantId() companyId: string, @CurrentUser() user: SessionUser) {
        return this.metaConnection.authorizeMeta(companyId, user.userId);
    }
    @Post('meta/connect')
    @Roles('OWNER')
    @HttpCode(200)
    meta(
        @TenantId() companyId: string,
        @CurrentUser() user: SessionUser,
        @Body(new ZodValidationPipe(metaSchema)) body: z.infer<typeof metaSchema>,
    ) {
        return this.metaConnection.connectMeta(companyId, user.userId, body);
    }
    @Post(':id/refresh')
    @Roles('OWNER')
    @HttpCode(200)
    refresh(@TenantId() companyId: string, @Param('id', ParseUUIDPipe) id: string) {
        return this.whatsapp.refresh(companyId, id);
    }
    @Delete(':id')
    @Roles('OWNER')
    @HttpCode(204)
    disconnect(@TenantId() companyId: string, @Param('id', ParseUUIDPipe) id: string) {
        return this.whatsapp.disconnect(companyId, id);
    }
}
