import { Inject, Injectable } from '@nestjs/common';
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
    ) {}
    listCompany(companyId: string, page: PageRequest, search?: string) {
        return this.invitations.listCompanyUsers(companyId, page, search);
    }
    listMine(user: SessionUser) {
        return this.invitations.listForEmail(user.authenticatedEmail ?? user.email);
    }
    accept(id: string, user: SessionUser) {
        return this.lifecycle.accept(id, user);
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
