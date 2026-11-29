import { Inject, Injectable, Logger } from '@nestjs/common';
import type { IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import { grantMembership } from '@/domain/auth/kontal-memberships-claim.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';
import type { PageRequest } from '@/domain/pagination.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import {
    INVITATION_REPOSITORY,
    type IInvitationRepository,
    type InvitationInput,
} from '@/domain/invitations/invitation.repository.interface.js';
import { requireInvitationManager } from '@/domain/invitations/invitation.policy.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { InvitationLifecycleService } from './invitation-lifecycle.service.js';
import { InvitationDeliveryService } from './invitation-delivery.service.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
@Injectable()
export class InvitationsService {
    constructor(
        @Inject(INVITATION_REPOSITORY) private readonly invitations: IInvitationRepository,
        private readonly lifecycle: InvitationLifecycleService,
        private readonly delivery: InvitationDeliveryService,
        @Inject(FIREBASE_ACCOUNTS) private readonly accounts: IFirebaseAccounts,
    ) {}
    private readonly logger = new Logger(InvitationsService.name);
    listCompany(companyId: string, page: PageRequest, search?: string) {
        return this.invitations.listCompanyUsers(companyId, page, search);
    }
    listMine(user: SessionUser) {
        return this.invitations.listForEmail(user.authenticatedEmail ?? user.email);
    }
    /** Aceita o convite e grava a empresa no acesso ao Kontal da conta, para o login levar ao Kontal. */
    async accept(id: string, user: SessionUser): Promise<{ companyId: string }> {
        const { companyId, role } = await this.lifecycle.accept(id, user);
        try {
            const account = await this.accounts.findByEmail(user.authenticatedEmail ?? user.email);
            if (account)
                await this.accounts.setMemberships(
                    account.uid,
                    grantMembership(account.memberships, { companyId, role }),
                );
        } catch (error) {
            this.logger.warn(`Acesso ao Kontal não gravado na conta: ${String(error)}`);
        }
        return { companyId };
    }
    async create(ctx: ResolvedTenantCtx, input: InvitationInput) {
        requireInvitationManager(ctx.membershipRole);
        await this.delivery.prepare(
            ctx.companyId,
            input.email,
            input.deliveryChannels ?? ['EMAIL'],
            normalizeWhatsAppPhone(input.phone),
        );
        const invite = await this.lifecycle.create(ctx.companyId, ctx.userId, input);
        return { id: invite.id, deliveryStatus: 'PENDING' as const };
    }
    async resend(ctx: ResolvedTenantCtx, id: string) {
        requireInvitationManager(ctx.membershipRole);
        const invite = await this.invitations.findById(ctx.companyId, id);
        if (!invite)
            throw new DomainError(ErrorCode.INVITATION_UNAVAILABLE, 'Convite indisponível.');
        await this.delivery.prepare(
            ctx.companyId,
            invite.email,
            invite.deliveryChannels ?? ['EMAIL'],
            invite.phone,
        );
        const saved = await this.lifecycle.resend(ctx.companyId, id, ctx.userId);
        return { id: saved.id, deliveryStatus: 'PENDING' as const };
    }
    revoke(ctx: ResolvedTenantCtx, id: string) {
        requireInvitationManager(ctx.membershipRole);
        return this.lifecycle.revoke(ctx.companyId, id);
    }
}
