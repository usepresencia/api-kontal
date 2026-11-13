import { Module } from '@nestjs/common';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { UnsubscribeController } from './unsubscribe.controller.js';

@Module({
    controllers: [UnsubscribeController],
    providers: [PartyConsentService],
    exports: [PartyConsentService],
})
export class ConsentModule {}
