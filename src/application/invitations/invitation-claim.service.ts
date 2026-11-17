import { Inject, Injectable } from '@nestjs/common';
import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import { IDENTITY_TOOLKIT, type IIdentityToolkit } from '@/domain/auth/identity-toolkit.port.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    INVITATION_UNIT_OF_WORK,
    type IInvitationUnitOfWork,
} from '@/domain/invitations/invitation-unit-of-work.interface.js';
import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';
import { hashInvitationToken } from '@/domain/invitations/invitation-token.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import { AttemptLimiter } from './attempt-limiter.js';

const HOUR_MS = 60 * 60_000;

export interface InvitationPreview {
    id: string;
    companyName: string;
    invitedEmail: string;
    role: MembershipRole;
    /** NEW: ainda não tem conta, entra pelo link e define a senha; PASSWORD: já tem conta, entra pelo login. */
    account: 'NEW' | 'PASSWORD';
}

/** E-mail com o início do usuário visível: na***@gmail.com. */
function maskEmail(email: string): string {
    const [user, domain] = email.split('@');
    return `${user.slice(0, 2)}***@${domain}`;
}

const unavailable = () =>
    new DomainError(
        ErrorCode.INVITATION_UNAVAILABLE,
        'Este convite não vale mais. Peça um novo ao responsável pela empresa.',
    );
const tooManyAttempts = () =>
    new DomainError(ErrorCode.INVITATION_COOLDOWN, 'Muitas tentativas. Tente de novo mais tarde.');

/** Abre o convite pelo link: mostra o convite e abre a sessão de quem ainda não tem senha. */
@Injectable()
export class InvitationClaimService {
    private readonly byToken = new AttemptLimiter(10, HOUR_MS);

    constructor(
        @Inject(INVITATION_UNIT_OF_WORK) private readonly work: IInvitationUnitOfWork,
        @Inject(FIREBASE_ACCOUNTS) private readonly accounts: IFirebaseAccounts,
        @Inject(IDENTITY_TOOLKIT) private readonly toolkit: IIdentityToolkit,
    ) {}

    /** @throws DomainError INVITATION_UNAVAILABLE */
    async preview(token: string): Promise<InvitationPreview> {
        const invite = await this.pending(token);
        const account = await this.accounts.findByEmail(invite.email);
        return {
            id: invite.id,
            companyName: invite.company.name,
            invitedEmail: maskEmail(invite.email),
            role: invite.role,
            account: account ? 'PASSWORD' : 'NEW',
        };
    }

    /**
     * Cria a conta do convidado se preciso e devolve um ID token da sessão dele.
     * @throws DomainError INVITATION_UNAVAILABLE, INVITATION_CONFLICT (conta com senha),
     *   INVITATION_COOLDOWN (tentativas), INVITATION_LINK_DISABLED (sem chave web do Firebase)
     */
    async session(token: string): Promise<{ idToken: string }> {
        if (!this.toolkit.configured())
            throw new DomainError(
                ErrorCode.INVITATION_LINK_DISABLED,
                'Entrar pelo link do convite não está disponível. Entre pelo login.',
            );
        const invite = await this.pending(token);
        if (!this.byToken.hit(invite.id)) throw tooManyAttempts();
        // Conta que já existe, com ou sem senha, só entra pelo login: o link não abre sessão nela.
        if (await this.accounts.findByEmail(invite.email))
            throw new DomainError(
                ErrorCode.INVITATION_CONFLICT,
                'Este e-mail já tem conta. Entre pelo login para aceitar o convite.',
            );
        const account = await this.accounts
            .create({ email: invite.email, ...(invite.name ? { name: invite.name } : {}) })
            .catch((error: unknown) => {
                // Outro clique criou a conta ao mesmo tempo: segue a mesma regra de conta existente.
                if ((error as { code?: string }).code === 'auth/email-already-exists')
                    throw new DomainError(
                        ErrorCode.INVITATION_CONFLICT,
                        'Este e-mail já tem conta. Entre pelo login para aceitar o convite.',
                    );
                throw error;
            });
        // O dono indicou este e-mail no convite e o link só chega por ele: vale como verificação.
        await this.accounts.verifyEmail(account.uid);
        return this.toolkit.signInWithCustomToken(await this.accounts.customToken(account.uid));
    }

    private async pending(token: string): Promise<InvitationRecord> {
        const invite = await this.work.transaction(tx =>
            tx.invitationByTokenHash(hashInvitationToken(token)),
        );
        if (!invite || invite.status !== 'PENDING' || invite.expiresAt <= new Date())
            throw unavailable();
        return invite;
    }
}
