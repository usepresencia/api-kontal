import { Body, Controller, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AsaasWebhookService } from '@/application/asaas/asaas-webhook.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';

/** Webhook do Asaas de uma empresa: a autenticação é o token enviado no cabeçalho. */
@Controller('public/integrations/asaas/webhook')
@Public()
export class AsaasWebhookController {
    constructor(private readonly webhook: AsaasWebhookService) {}

    @Post(':integrationId') @HttpCode(200) async receive(
        @Param('integrationId', new ParseUUIDPipe()) integrationId: string,
        @Headers('asaas-access-token') token: string | undefined,
        @Body() body: unknown,
    ) {
        await this.webhook.receive(integrationId, token, body);
        return { received: true };
    }
}
