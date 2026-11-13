import { Module } from '@nestjs/common';
import { AsaasIntegrationService } from '@/application/asaas/asaas-integration.service.js';
import { CREDENTIAL_CIPHER } from '@/domain/whatsapp/credential-cipher.port.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';
import { AsaasIntegrationController } from './asaas-integration.controller.js';

@Module({
    imports: [AsaasGatewayModule],
    controllers: [AsaasIntegrationController],
    providers: [
        AsaasIntegrationService,
        { provide: CREDENTIAL_CIPHER, useClass: CredentialCipher },
    ],
    exports: [AsaasIntegrationService],
})
export class AsaasModule {}
