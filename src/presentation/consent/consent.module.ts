import { Module } from '@nestjs/common';
import { ConsentRequestService } from '@/application/consent/consent-request.service.js';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { UnsubscribeController } from './unsubscribe.controller.js';

@Module({
    imports: [WhatsAppModule],
    controllers: [UnsubscribeController],
    providers: [PartyConsentService, ConsentRequestService],
    exports: [PartyConsentService, ConsentRequestService],
})
export class ConsentModule {}
