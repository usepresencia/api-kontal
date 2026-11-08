import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

export const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const INVITATION_COOLDOWN_MS = 60_000;
export const normalizeInvitationEmail = (email: string) => email.trim().toLowerCase();

export function requireInvitationManager(role: MembershipRole): void {
    if (role !== 'OWNER')
        throw new DomainError(
            ErrorCode.FORBIDDEN,
            'Apenas o proprietário pode gerenciar convites.',
        );
}

export function requireInvitee(user: SessionUser, email: string): void {
    if (
        !user.emailVerified ||
        normalizeInvitationEmail(user.authenticatedEmail ?? user.email) !== email
    ) {
        throw new DomainError(
            ErrorCode.FORBIDDEN,
            'Entre com o e-mail convidado e verificado para aceitar este convite.',
        );
    }
}

export function requirePendingInvitation(
    invitation: { status: string; expiresAt: Date },
    now: Date,
): void {
    if (invitation.status !== 'PENDING' || invitation.expiresAt <= now) {
        throw new DomainError(
            ErrorCode.INVITATION_UNAVAILABLE,
            'Este convite expirou ou não está mais disponível.',
        );
    }
}
