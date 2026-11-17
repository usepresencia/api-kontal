import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { InvitationClaimService } from '@/application/invitations/invitation-claim.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';

/** IP do cliente: o último valor do X-Forwarded-For, que é o que o proxy acrescenta. */
function clientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    const chain = (Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? '')).split(',');
    return chain.at(-1)?.trim() || req.ip || 'desconhecido';
}

/** Link do convite enviado ao convidado: não exige login, só o token. */
@Controller('public/invitations')
@Public()
export class PublicInvitationsController {
    constructor(private readonly claims: InvitationClaimService) {}

    @Get(':token') preview(@Param('token') token: string) {
        return this.claims.preview(token);
    }

    @Post(':token/session') @HttpCode(200) session(
        @Param('token') token: string,
        @Req() req: Request,
    ) {
        return this.claims.session(token, clientIp(req));
    }
}
