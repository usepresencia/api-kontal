import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-custom';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { extractBearerToken } from '@/infrastructure/auth/bearer-token.js';
import { MembershipReconciler } from '@/infrastructure/auth/membership.reconciler.js';
import { AccessTokenVerifier } from '@/infrastructure/auth/access-token.verifier.js';
import { PlatformRoleResolver } from '@/infrastructure/auth/platform-role.resolver.js';
import { SessionUserAssembler } from '@/infrastructure/auth/session-user.assembler.js';
import { UserProvisioner } from '@/infrastructure/auth/user-provisioner.js';

@Injectable()
export class AccessTokenStrategy extends PassportStrategy(Strategy, 'access-token') {
    constructor(
        private readonly verifier: AccessTokenVerifier,
        private readonly provisioner: UserProvisioner,
        private readonly platformRoles: PlatformRoleResolver,
        private readonly assembler: SessionUserAssembler,
        private readonly reconciler: MembershipReconciler,
    ) {
        super();
    }

    /** Autentica a requisição e devolve o `SessionUser` que vira `request.user`. */
    async validate(req: { headers: { authorization?: string } }): Promise<SessionUser> {
        const token = extractBearerToken(req.headers.authorization);
        const person = await this.verifier.verify(token);
        const user = await this.provisioner.provision(person);
        const platformRole = await this.platformRoles.resolve(
            user.id,
            person.claims['platformRole'],
        );
        await this.reconciler.reconcile(user.id, person.claims['kontalMemberships']);
        return {
            ...(await this.assembler.assemble(user, platformRole)),
            emailVerified: person.emailVerified,
            authenticatedEmail: person.email,
        };
    }
}
