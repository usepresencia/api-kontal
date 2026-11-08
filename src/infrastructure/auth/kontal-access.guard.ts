import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { SessionUserAssembler } from '@/infrastructure/auth/session-user.assembler.js';
import { Reflector } from '@nestjs/core';
import { hasKontalAccess } from '@/domain/auth/kontal-access.policy.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { AuthenticatedRequest } from '@/infrastructure/auth/auth-request.types.js';
import {
    INVITATION_REPOSITORY,
    type IInvitationRepository,
} from '@/domain/invitations/invitation.repository.interface.js';
import { INVITEE_ACCESS } from '@/infrastructure/auth/invitee-access.decorator.js';
import { isPublicRoute } from '@/infrastructure/auth/is-public-route.js';
import { CodedHttpException } from '@/presentation/errors/coded-http.exception.js';

/** Permite platform users com papel liberado e usuários com empresa ativa no Kontal. */
@Injectable()
export class KontalAccessGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        @Inject(INVITATION_REPOSITORY) private readonly invitations: IInvitationRepository,
        private readonly assembler: SessionUserAssembler,
    ) {}

    canActivate(context: ExecutionContext): boolean | Promise<boolean> {
        if (isPublicRoute(this.reflector, context)) return true;

        const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
        if (!user) {
            throw new CodedHttpException(401, ErrorCode.UNAUTHORIZED, 'Usuário não autenticado');
        }
        if (!hasKontalAccess(user)) {
            const inviteeAccess = this.reflector.getAllAndOverride<boolean>(INVITEE_ACCESS, [
                context.getHandler(),
                context.getClass(),
            ]);
            if (inviteeAccess && !user.isPlatformUser) {
                return this.invitations
                    .hasPending(user.authenticatedEmail ?? user.email)
                    .then(async pending => {
                        if (pending) return true;
                        // Outro aceite pode ter substituído o convite por um vínculo após a autenticação.
                        user.memberships = await this.assembler.loadMemberships(user.userId);
                        if (!hasKontalAccess(user))
                            throw new CodedHttpException(
                                403,
                                ErrorCode.FORBIDDEN,
                                'Sem convite ou acesso ativo ao Kontal.',
                            );
                        return true;
                    });
            }
            throw new CodedHttpException(
                403,
                ErrorCode.FORBIDDEN,
                'Sem acesso ao Kontal para este usuário',
            );
        }
        return true;
    }
}
