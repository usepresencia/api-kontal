import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    Post,
    Put,
    Query,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { WhatsAppTemplateDeliveryService } from '@/application/whatsapp/whatsapp-template-delivery.service.js';
import { WhatsAppTemplatesService } from '@/application/whatsapp/whatsapp-templates.service.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';
import { pageQuerySchema } from '@/presentation/common/page-query.schema.js';
import { TEMPLATE_PURPOSES } from '@/domain/whatsapp/whatsapp-template.js';
import { templateDraftSchema } from './whatsapp-template.schemas.js';
const idSchema = z.union([z.string().regex(/^\d{5,30}$/), z.uuid()]);
/** Qualquer uso do template; a exigência de cada um é conferida pelo serviço. */
const purposeSchema = z.enum(TEMPLATE_PURPOSES);
const querySchema = pageQuerySchema.extend({
    search: z.string().max(100).default(''),
    status: z
        .enum([
            'ALL',
            'APPROVED',
            'READY',
            'PENDING',
            'REJECTED',
            'PAUSED',
            'DISABLED',
            'IN_APPEAL',
            'PENDING_DELETION',
        ])
        .default('ALL'),
});
const bindingSchema = z.strictObject({ templateId: idSchema.nullable() });
@Controller('company/whatsapp/templates')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles('OWNER')
export class WhatsAppTemplatesController {
    constructor(
        private readonly templates: WhatsAppTemplatesService,
        private readonly delivery: WhatsAppTemplateDeliveryService,
    ) {}
    @Get() list(
        @TenantId() companyId: string,
        @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
    ) {
        return this.templates.list(
            companyId,
            { page: query.page, pageSize: query.pageSize },
            query.search,
            query.status,
        );
    }
    @Post() create(
        @TenantId() companyId: string,
        @Body(new ZodValidationPipe(templateDraftSchema)) body: z.infer<typeof templateDraftSchema>,
    ) {
        return this.templates.save(companyId, body);
    }
    @Post('media')
    @HttpCode(200)
    @UseInterceptors(
        FileInterceptor('file', { limits: { fileSize: 16 * 1024 * 1024, files: 1, fields: 0 } }),
    )
    upload(
        @TenantId() companyId: string,
        @UploadedFile() file: { buffer: Buffer; mimetype: string; size: number } | undefined,
    ) {
        if (!file) throw new BadRequestException('Envie um arquivo.');
        return this.templates.upload(companyId, file);
    }
    @Get('bindings/:purpose')
    bindingStatus(
        @TenantId() companyId: string,
        @Param('purpose', new ZodValidationPipe(purposeSchema))
        purpose: z.infer<typeof purposeSchema>,
    ) {
        return this.delivery.bindingStatus(companyId, purpose);
    }
    @Put('bindings/:purpose')
    @HttpCode(204)
    bind(
        @TenantId() companyId: string,
        @Param('purpose', new ZodValidationPipe(purposeSchema))
        purpose: z.infer<typeof purposeSchema>,
        @Body(new ZodValidationPipe(bindingSchema)) body: z.infer<typeof bindingSchema>,
    ) {
        return this.templates.bind(companyId, purpose, body.templateId);
    }
    @Put(':id') update(
        @TenantId() companyId: string,
        @Param('id', new ZodValidationPipe(idSchema)) id: string,
        @Body(new ZodValidationPipe(templateDraftSchema)) body: z.infer<typeof templateDraftSchema>,
    ) {
        return this.templates.save(companyId, body, id);
    }
    @Delete(':id')
    @HttpCode(204)
    remove(
        @TenantId() companyId: string,
        @Param('id', new ZodValidationPipe(idSchema)) id: string,
    ) {
        return this.templates.remove(companyId, id);
    }
}
