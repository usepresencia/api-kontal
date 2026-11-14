import { forwardRef, Module } from '@nestjs/common';
import { ConsentReplyService } from '@/application/consent/consent-reply.service.js';
import { ConsentRequestService } from '@/application/consent/consent-request.service.js';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { WhatsAppModule } from '@/presentation/whatsapp/whatsapp.module.js';
import { UnsubscribeController } from './unsubscribe.controller.js';

@Module({
    imports: [forwardRef(() => WhatsAppModule)],
    controllers: [UnsubscribeController],
    providers: [PartyConsentService, ConsentRequestService, ConsentReplyService],
    exports: [PartyConsentService, ConsentRequestService, ConsentReplyService],
})
export class ConsentModule {}
