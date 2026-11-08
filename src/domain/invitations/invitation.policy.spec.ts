import type { SessionUser } from '@/domain/auth/session-user.js';
import {
    normalizeInvitationEmail,
    requireInvitee,
    requireInvitationManager,
    requirePendingInvitation,
} from './invitation.policy.js';
const user = {
    email: 'ana@example.com',
    authenticatedEmail: 'ana@example.com',
    emailVerified: true,
} as SessionUser;
describe('invitation policy', () => {
    it('normaliza e-mail', () =>
        expect(normalizeInvitationEmail(' ANA@Example.com ')).toBe('ana@example.com'));
    it.each(['OPERATIONAL', 'ACCOUNTANT', 'SUPPORT'] as const)('nega gestão por %s', role =>
        expect(() => requireInvitationManager(role)).toThrow(),
    );
    it('aceita OWNER', () => expect(() => requireInvitationManager('OWNER')).not.toThrow());
    it('aceita somente o e-mail autenticado e verificado', () => {
        expect(() => requireInvitee(user, 'ana@example.com')).not.toThrow();
        expect(() =>
            requireInvitee({ ...user, emailVerified: false }, 'ana@example.com'),
        ).toThrow();
        expect(() => requireInvitee(user, 'outra@example.com')).toThrow();
    });
    it('não usa e-mail antigo do banco quando a identidade Firebase mudou', () => {
        expect(() =>
            requireInvitee({ ...user, authenticatedEmail: 'novo@example.com' }, 'ana@example.com'),
        ).toThrow();
    });
    it.each(['ACCEPTED', 'REVOKED'])('nega convite %s', status =>
        expect(() =>
            requirePendingInvitation(
                { status, expiresAt: new Date('2030-01-01') },
                new Date('2026-01-01'),
            ),
        ).toThrow(),
    );
    it('nega convite exatamente no vencimento', () =>
        expect(() =>
            requirePendingInvitation(
                { status: 'PENDING', expiresAt: new Date('2026-01-01') },
                new Date('2026-01-01'),
            ),
        ).toThrow());
});
