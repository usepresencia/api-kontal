import { Module } from '@nestjs/common';
import { AsaasIntegrationService } from '@/application/asaas/asaas-integration.service.js';
import { AsaasIntegrationHooks } from '@/application/asaas/asaas-integration-hooks.js';
import { ChargeHooksService } from '@/application/asaas/charge-hooks.service.js';
import { AsaasWebhookService } from '@/application/asaas/asaas-webhook.service.js';
import { ChargeOptionsService } from '@/application/asaas/charge-options.service.js';
import { PresetReadinessService } from '@/application/asaas/preset-readiness.service.js';
import { PayLinkService } from '@/application/asaas/pay-link.service.js';
import { AsaasPaymentIssuer } from '@/application/asaas/asaas-payment-issuer.service.js';
import { ChargePreparer } from '@/application/asaas/charge-preparer.service.js';
import { ChargeService } from '@/application/asaas/charge.service.js';
import { CREDENTIAL_CIPHER } from '@/domain/whatsapp/credential-cipher.port.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';
import { AsaasIntegrationController } from './asaas-integration.controller.js';
import { AsaasWebhookController } from './asaas-webhook.controller.js';
import { PayLinkController } from './pay-link.controller.js';
import { ChargeOptionsController } from './charge-options.controller.js';
import { ChargesController } from './charges.controller.js';

@Module({
    imports: [AsaasGatewayModule],
    controllers: [
        AsaasIntegrationController,
        ChargesController,
        PayLinkController,
        AsaasWebhookController,
        ChargeOptionsController,
    ],
    providers: [
        AsaasIntegrationService,
        AsaasIntegrationHooks,
        ChargeService,
        ChargePreparer,
        AsaasPaymentIssuer,
        ChargeHooksService,
        PayLinkService,
        PresetReadinessService,
        ChargeOptionsService,
        AsaasWebhookService,
        { provide: CREDENTIAL_CIPHER, useClass: CredentialCipher },
    ],
    exports: [AsaasIntegrationService, AsaasIntegrationHooks, ChargeService, ChargeHooksService],
})
export class AsaasModule {}
