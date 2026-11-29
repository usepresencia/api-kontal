import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { WhatsAppConversationService } from '@/application/whatsapp/whatsapp-conversation.service.js';
import { WRITE_ROLES } from '@/domain/auth/permissions.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';
import { whatsappPhoneSchema } from './whatsapp-conversation.schemas.js';

const conversationQuery = z.strictObject({ phone: whatsappPhoneSchema });
const textBody = z.strictObject({
    phone: whatsappPhoneSchema,
    text: z.string().trim().min(1).max(1000),
});
const templateBody = z.strictObject({
    phone: whatsappPhoneSchema,
    templateId: z.string().min(1).max(250),
    parameters: z.array(z.string().max(1024)).max(20),
});

@Controller('company/whatsapp/:id')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles(...WRITE_ROLES)
export class WhatsAppConversationController {
    constructor(private readonly conversations: WhatsAppConversationService) {}
    @Get('conversation')
    conversation(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Query(new ZodValidationPipe(conversationQuery)) query: z.infer<typeof conversationQuery>,
    ) {
        return this.conversations.conversation(companyId, id, query.phone);
    }
    @Post('messages')
    @HttpCode(200)
    sendText(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(textBody)) body: z.infer<typeof textBody>,
    ) {
        return this.conversations.sendText(companyId, id, body.phone, body.text);
    }
    @Post('messages/template')
    @HttpCode(200)
    sendTemplate(
        @TenantId() companyId: string,
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(templateBody)) body: z.infer<typeof templateBody>,
    ) {
        return this.conversations.sendTemplate(
            companyId,
            id,
            body.phone,
            body.templateId,
            body.parameters,
        );
    }
}
