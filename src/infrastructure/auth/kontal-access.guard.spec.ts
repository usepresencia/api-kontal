import { PlatformRole } from '@/domain/auth/platform-role.js';
import type { SessionUserAssembler } from '@/infrastructure/auth/session-user.assembler.js';
import { KontalAccessGuard } from '@/infrastructure/auth/kontal-access.guard.js';
import { fakeReflector, makeContext } from '@test/support/execution-context.js';

const platformUser = (platformRole: PlatformRole) => ({
    userId: 'u1',
    isPlatformUser: true,
    platformRole,
});

describe('KontalAccessGuard', () => {
    const loadMemberships = vi.fn().mockResolvedValue([]);
    const assembler = { loadMemberships } as unknown as SessionUserAssembler;
    beforeEach(() => loadMemberships.mockResolvedValue([]));
    const invitations = {
        hasPending: vi.fn().mockResolvedValue(false),
    } as unknown as import('@/domain/invitations/invitation.repository.interface.js').IInvitationRepository;
    const guard = new KontalAccessGuard(fakeReflector(), invitations, assembler);

    it('libera rotas @Public()', () => {
        const publicGuard = new KontalAccessGuard(
            fakeReflector({ isPublic: true }),
            invitations,
            assembler,
        );
        expect(publicGuard.canActivate(makeContext().ctx)).toBe(true);
    });

    it.each([PlatformRole.INTERNAL_ADMIN, PlatformRole.INTERNAL_BILLING])('libera %s', role => {
        const { ctx } = makeContext({ user: platformUser(role) });
        expect(guard.canActivate(ctx)).toBe(true);
    });

    it.each([PlatformRole.INTERNAL_SUPPORT, PlatformRole.COPYWRITE])(
        '403 FORBIDDEN para %s',
        role => {
            const { ctx } = makeContext({ user: platformUser(role) });
            expect(() => guard.canActivate(ctx)).toThrow(
                expect.objectContaining({ code: 'FORBIDDEN' }),
            );
        },
    );

    const member = (isActive: boolean) => ({
        userId: 'u1',
        isPlatformUser: false,
        memberships: [
            { companyId: 'c1', role: 'OWNER', isActive, company: { id: 'c1', name: 'Empresa' } },
        ],
    });

    it('libera usuário comum com empresa ativa', () => {
        const { ctx } = makeContext({ user: member(true) });
        expect(guard.canActivate(ctx)).toBe(true);
    });

    it('403 FORBIDDEN para usuário comum sem empresa ativa (cliente da Presencia)', () => {
        for (const user of [member(false), { ...member(true), memberships: [] }]) {
            const { ctx } = makeContext({ user });
            expect(() => guard.canActivate(ctx)).toThrow(
                expect.objectContaining({ code: 'FORBIDDEN' }),
            );
        }
    });

    it('limita a exceção de onboarding a rotas marcadas e convite válido', async () => {
        const repository = {
            hasPending: vi.fn().mockResolvedValue(true),
        } as unknown as import('@/domain/invitations/invitation.repository.interface.js').IInvitationRepository;
        const inviteGuard = new KontalAccessGuard(
            fakeReflector({ inviteeAccess: true }),
            repository,
            assembler,
        );
        const { ctx } = makeContext({
            user: {
                userId: 'u1',
                email: 'antigo@example.com',
                authenticatedEmail: 'novo@example.com',
                isPlatformUser: false,
                memberships: [],
            },
        });
        await expect(inviteGuard.canActivate(ctx)).resolves.toBe(true);
        expect(repository.hasPending).toHaveBeenCalledWith('novo@example.com');
        vi.mocked(repository.hasPending).mockResolvedValue(false);
        await expect(inviteGuard.canActivate(ctx)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('reconsulta vínculo quando outro aceite consumiu o convite após autenticar', async () => {
        const repository = {
            hasPending: vi.fn().mockResolvedValue(false),
        } as unknown as import('@/domain/invitations/invitation.repository.interface.js').IInvitationRepository;
        const inviteGuard = new KontalAccessGuard(
            fakeReflector({ inviteeAccess: true }),
            repository,
            assembler,
        );
        loadMemberships.mockResolvedValue([
            {
                companyId: 'c1',
                role: 'OPERATIONAL',
                isActive: true,
                company: { id: 'c1', name: 'Empresa' },
            },
        ]);
        const { ctx } = makeContext({
            user: { userId: 'u1', email: 'a@example.com', isPlatformUser: false, memberships: [] },
        });
        await expect(inviteGuard.canActivate(ctx)).resolves.toBe(true);
        expect(loadMemberships).toHaveBeenCalledWith('u1');
    });

    it('401 UNAUTHORIZED quando não há usuário na requisição', () => {
        expect(() => guard.canActivate(makeContext().ctx)).toThrow(
            expect.objectContaining({ code: 'UNAUTHORIZED' }),
        );
    });
});
