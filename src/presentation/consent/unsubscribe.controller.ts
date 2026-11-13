import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';

/** Descadastro de e-mail por link assinado: não exige login. */
@Controller('public/consent/unsubscribe')
@Public()
export class UnsubscribeController {
    constructor(private readonly consent: PartyConsentService) {}

    @Get(':token') describe(@Param('token') token: string) {
        return this.consent.describeUnsubscribe(token);
    }

    @Post(':token') @HttpCode(204) async unsubscribe(@Param('token') token: string) {
        await this.consent.unsubscribeEmail(token);
    }
}
