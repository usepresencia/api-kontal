import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { InvitationClaimService } from '@/application/invitations/invitation-claim.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';

/** Link do convite enviado ao convidado: não exige login, só o token. */
@Controller('public/invitations')
@Public()
export class PublicInvitationsController {
    constructor(private readonly claims: InvitationClaimService) {}

    @Get(':token') preview(@Param('token') token: string) {
        return this.claims.preview(token);
    }

    @Post(':token/password-code') @HttpCode(200) passwordCode(@Param('token') token: string) {
        return this.claims.passwordCode(token);
    }
}
