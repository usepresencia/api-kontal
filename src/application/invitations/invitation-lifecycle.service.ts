import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    InvitationInput,
    InvitationRecord,
} from '@/domain/invitations/invitation.repository.interface.js';
import {
    INVITATION_UNIT_OF_WORK,
    type IInvitationUnitOfWork,
    type InvitationTransaction,
} from '@/domain/invitations/invitation-unit-of-work.interface.js';
import {
    INVITATION_COOLDOWN_MS,
    INVITATION_LIFETIME_MS,
    normalizeInvitationEmail,
    requireInvitee,
    requirePendingInvitation,
} from '@/domain/invitations/invitation.policy.js';
import { NotificationType } from '@/domain/notifications/notification.repository.interface.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { newInvitationToken } from '@/domain/invitations/invitation-token.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';

const unavailable = () =>
    new DomainError(ErrorCode.INVITATION_UNAVAILABLE, 'Convite não encontrado ou indisponível.');
const conflict = () =>
    new DomainError(
        ErrorCode.INVITATION_CONFLICT,
        'Este e-mail já possui acesso ou um convite válido para esta empresa.',
    );

@Injectable()
export class InvitationLifecycleService {
    constructor(
        @Inject(INVITATION_UNIT_OF_WORK) private readonly work: IInvitationUnitOfWork,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
    ) {}
    /** Novo token do link do convite: o hash para encontrá-lo e o texto cifrado para a entrega. */
    private claimToken(invitationId: string) {
        const { token, hash } = newInvitationToken();
        return {
            claimTokenHash: hash,
            claimTokenCiphertext: this.cipher.encrypt(token, `invitation:${invitationId}`),
        };
    }
    private async activeCompany(tx: InvitationTransaction, companyId: string) {
        const company = await tx.company(companyId);
        if (!company?.isActive)
            throw new DomainError(ErrorCode.COMPANY_NOT_FOUND, 'Empresa inativa ou indisponível.');
        return company;
    }
    private async eligible(tx: InvitationTransaction, companyId: string, email: string) {
        const recipient = await tx.recipient(email);
        if (recipient?.isPlatformUser)
            throw new DomainError(
                ErrorCode.INVITATION_CONFLICT,
                'O acesso deste usuário é gerenciado pela plataforma.',
            );
        if (await tx.memberExists(companyId, email)) throw conflict();
        return recipient;
    }
    private async allowSend(
        tx: InvitationTransaction,
        companyId: string,
        actorId: string,
        now: Date,
        lastSentAt?: Date,
    ) {
        if (lastSentAt && now.getTime() - lastSentAt.getTime() < INVITATION_COOLDOWN_MS)
            throw new DomainError(
                ErrorCode.INVITATION_COOLDOWN,
                'Aguarde um minuto antes de enviar novamente.',
            );
        const counts = await tx.sendCounts(
            companyId,
            actorId,
            new Date(now.getTime() - 10 * 60_000),
        );
        if (counts.company >= 20 || counts.actor >= 20)
            throw new DomainError(
                ErrorCode.INVITATION_COOLDOWN,
                'Limite de convites atingido. Tente novamente mais tarde.',
            );
    }
    create(
        companyId: string,
        invitedById: string,
        input: InvitationInput,
    ): Promise<InvitationRecord> {
        return this.work.transaction(async tx => {
            const now = new Date();
            const email = normalizeInvitationEmail(input.email);
            const company = await this.activeCompany(tx, companyId);
            const recipient = await this.eligible(tx, companyId, email);
            const existing = await tx.invitationByEmail(companyId, email);
            if (existing?.status === 'PENDING' && existing.expiresAt > now) throw conflict();
            await this.allowSend(tx, companyId, invitedById, now, existing?.lastSentAt);
            const invitationId = existing?.id ?? randomUUID();
            const invitation = await tx.save({
                id: invitationId,
                companyId,
                email,
                deliveryChannels: input.deliveryChannels ?? ['EMAIL'],
                phone: normalizeWhatsAppPhone(input.phone),
                name: input.name?.trim() || null,
                role: input.role,
                invitedById,
                status: 'PENDING',
                deliveryStatus: 'PENDING',
                expiresAt: new Date(now.getTime() + INVITATION_LIFETIME_MS),
                lastSentAt: now,
                acceptedAt: null,
                company: { name: company.name },
                ...this.claimToken(invitationId),
            });
            await tx.recordSend(invitation.id, companyId, invitedById, now);
            if (recipient)
                await tx.notify({
                    companyId,
                    userId: recipient.id,
                    title: 'Convite para uma empresa',
                    description: `Você recebeu um convite para acessar ${company.name}.`,
                    type: NotificationType.INVITATION_RECEIVED,
                });
            return invitation;
        });
    }
    resend(companyId: string, id: string, invitedById: string): Promise<InvitationRecord> {
        return this.work.transaction(async tx => {
            const invite = await tx.invitation(id, companyId);
            if (!invite || invite.status !== 'PENDING') throw unavailable();
            await this.activeCompany(tx, companyId);
            await this.eligible(tx, companyId, invite.email);
            const now = new Date();
            await this.allowSend(tx, companyId, invitedById, now, invite.lastSentAt);
            const saved = await tx.save({
                ...invite,
                invitedById,
                lastSentAt: now,
                expiresAt: new Date(now.getTime() + INVITATION_LIFETIME_MS),
                deliveryStatus: 'PENDING',
                ...this.claimToken(id),
            });
            await tx.recordSend(id, companyId, invitedById, now);
            return saved;
        });
    }
    revoke(companyId: string, id: string): Promise<void> {
        return this.work.transaction(async tx => {
            const invite = await tx.invitation(id, companyId);
            if (!invite || invite.status !== 'PENDING') throw unavailable();
            await tx.save({ ...invite, status: 'REVOKED' });
        });
    }
    accept(id: string, user: SessionUser): Promise<{ companyId: string; role: MembershipRole }> {
        return this.work.transaction(async tx => {
            const invite = await tx.invitation(id);
            if (!invite) throw unavailable();
            requireInvitee(user, invite.email);
            if (user.isPlatformUser)
                throw new DomainError(
                    ErrorCode.FORBIDDEN,
                    'Os acessos de plataforma são gerenciados separadamente.',
                );
            await this.activeCompany(tx, invite.companyId);
            const existing = await tx.membership(invite.companyId, user.userId);
            if (invite.status === 'ACCEPTED' && existing?.isActive)
                return { companyId: invite.companyId, role: existing.role };
            const now = new Date();
            requirePendingInvitation(invite, now);
            if (!existing?.isActive)
                await tx.grant(invite.companyId, user.userId, invite.role, now);
            await tx.save({ ...invite, status: 'ACCEPTED', acceptedAt: now });
            if (invite.phone) await tx.claimMemberPhone(user.userId, invite.phone);
            await tx.enqueueMemberConsent(invite.companyId, user.userId);
            await tx.notify({
                companyId: invite.companyId,
                userId: invite.invitedById,
                title: 'Convite aceito',
                description: `${user.name} aceitou o convite para acessar a empresa.`,
                type: NotificationType.INVITATION_ACCEPTED,
            });
            // Vínculo ativo é mantido como está: vale o papel dele, não o do convite.
            return {
                companyId: invite.companyId,
                role: existing?.isActive ? existing.role : invite.role,
            };
        });
    }
}
