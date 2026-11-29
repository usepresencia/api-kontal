import { UnauthorizedException } from '@nestjs/common';
import type { SessionUser } from '@/domain/auth/session-user.js';
import type { UserEntity } from '@/domain/entities/user.entity.js';
import { AccessTokenStrategy } from '@/infrastructure/auth/access-token.strategy.js';
import type { AccessTokenVerifier } from '@/infrastructure/auth/access-token.verifier.js';
import type { PlatformRoleResolver } from '@/infrastructure/auth/platform-role.resolver.js';
import type { MembershipReconciler } from '@/infrastructure/auth/membership.reconciler.js';
import type { SessionUserAssembler } from '@/infrastructure/auth/session-user.assembler.js';
import type { UserProvisioner } from '@/infrastructure/auth/user-provisioner.js';

const verifier = { verify: vi.fn() };
const provisioner = { provision: vi.fn() };
const platformRoles = { resolve: vi.fn() };
const assembler = { assemble: vi.fn() };
const reconciler = { reconcile: vi.fn() };

const strategy = new AccessTokenStrategy(
    verifier as unknown as AccessTokenVerifier,
    provisioner as unknown as UserProvisioner,
    platformRoles as unknown as PlatformRoleResolver,
    assembler as unknown as SessionUserAssembler,
    reconciler as unknown as MembershipReconciler,
);

const person = {
    firebaseUid: 'fb1',
    email: 'a@kontal.com',
    emailVerified: false,
    claims: { platformRole: 'INTERNAL_ADMIN' } as Record<string, unknown>,
};
const user = { id: 'u1' } as UserEntity;
const session = { userId: 'u1' } as SessionUser;
const withBearer = { headers: { authorization: 'Bearer tok' } };

beforeEach(() => {
    verifier.verify.mockReset().mockResolvedValue(person);
    provisioner.provision.mockReset().mockResolvedValue(user);
    platformRoles.resolve.mockReset().mockResolvedValue('INTERNAL_ADMIN');
    assembler.assemble.mockReset().mockResolvedValue(session);
    reconciler.reconcile.mockReset().mockResolvedValue(undefined);
});

describe('AccessTokenStrategy', () => {
    it('orquestra token → usuário → papel → sessão e devolve o SessionUser', async () => {
        await expect(strategy.validate(withBearer)).resolves.toEqual({
            ...session,
            emailVerified: false,
            authenticatedEmail: person.email,
        });
        expect(verifier.verify).toHaveBeenCalledWith('tok');
        expect(provisioner.provision).toHaveBeenCalledWith(person);
        expect(platformRoles.resolve).toHaveBeenCalledWith('u1', 'INTERNAL_ADMIN');
        expect(assembler.assemble).toHaveBeenCalledWith(user, 'INTERNAL_ADMIN');
    });

    it('alinha as memberships à claim kontalMemberships antes de montar a sessão', async () => {
        const claim = [{ companyId: 'c1', role: 'OWNER' }];
        verifier.verify.mockResolvedValue({
            ...person,
            claims: { kontalMemberships: claim },
        });
        const order: string[] = [];
        reconciler.reconcile.mockImplementation(async () => void order.push('reconcile'));
        assembler.assemble.mockImplementation(async () => {
            order.push('assemble');
            return session;
        });
        await strategy.validate(withBearer);
        expect(reconciler.reconcile).toHaveBeenCalledWith('u1', claim);
        expect(order).toEqual(['reconcile', 'assemble']);
    });

    it('sem a claim, o alinhamento recebe undefined para reconciliar os vínculos de origem CLAIM)', async () => {
        await strategy.validate(withBearer);
        expect(reconciler.reconcile).toHaveBeenCalledWith('u1', undefined);
    });

    it('401 sem header Authorization, sem verificar token', async () => {
        await expect(strategy.validate({ headers: {} })).rejects.toBeInstanceOf(
            UnauthorizedException,
        );
        expect(verifier.verify).not.toHaveBeenCalled();
    });

    it('não provisiona nada quando a verificação do token falha', async () => {
        verifier.verify.mockRejectedValue(new UnauthorizedException());
        await expect(strategy.validate(withBearer)).rejects.toBeInstanceOf(UnauthorizedException);
        expect(provisioner.provision).not.toHaveBeenCalled();
    });

    it('não resolve papel quando o provisionamento falha', async () => {
        provisioner.provision.mockRejectedValue(new Error('db down'));
        await expect(strategy.validate(withBearer)).rejects.toThrow('db down');
        expect(platformRoles.resolve).not.toHaveBeenCalled();
    });
});
