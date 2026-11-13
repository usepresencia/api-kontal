import { Module } from '@nestjs/common';
import { AsaasIntegrationService } from '@/application/asaas/asaas-integration.service.js';
import { ChargeHooksService } from '@/application/asaas/charge-hooks.service.js';
import { PayLinkService } from '@/application/asaas/pay-link.service.js';
import { ChargeService } from '@/application/asaas/charge.service.js';
import { CREDENTIAL_CIPHER } from '@/domain/whatsapp/credential-cipher.port.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';
import { AsaasIntegrationController } from './asaas-integration.controller.js';
import { PayLinkController } from './pay-link.controller.js';
import { ChargesController } from './charges.controller.js';

@Module({
    imports: [AsaasGatewayModule],
    controllers: [AsaasIntegrationController, ChargesController, PayLinkController],
    providers: [
        AsaasIntegrationService,
        ChargeService,
        ChargeHooksService,
        PayLinkService,
        { provide: CREDENTIAL_CIPHER, useClass: CredentialCipher },
    ],
    exports: [AsaasIntegrationService, ChargeService, ChargeHooksService],
})
export class AsaasModule {}
