import type { PageRequest } from '@/domain/pagination.js';
import { InvitationLifecycleService } from './invitation-lifecycle.service.js';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import {
    INVITATION_REPOSITORY,
    type IInvitationRepository,
    type InvitationInput,
    type InvitationRecord,
} from '@/domain/invitations/invitation.repository.interface.js';
import { requireInvitationManager } from '@/domain/invitations/invitation.policy.js';
import { EMAIL_TRANSPORT, type IEmailTransport } from '@/domain/email/email-transport.interface.js';

@Injectable()
export class InvitationsService {
    constructor(
        @Inject(INVITATION_REPOSITORY) private readonly invitations: IInvitationRepository,
        @Inject(EMAIL_TRANSPORT) private readonly mail: IEmailTransport,
        private readonly config: ConfigService<Env, true>,
        private readonly lifecycle: InvitationLifecycleService,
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
        this.mail.assertReady();
        return this.deliver(await this.lifecycle.create(ctx.companyId, ctx.userId, input));
    }
    async resend(ctx: ResolvedTenantCtx, id: string) {
        requireInvitationManager(ctx.membershipRole);
        this.mail.assertReady();
        return this.deliver(await this.lifecycle.resend(ctx.companyId, id, ctx.userId));
    }
    revoke(ctx: ResolvedTenantCtx, id: string) {
        requireInvitationManager(ctx.membershipRole);
        return this.lifecycle.revoke(ctx.companyId, id);
    }
    private async deliver(invite: InvitationRecord) {
        const actionUrl = new URL(
            '/convites',
            this.config.get('KONTAL_WEB_URL', { infer: true })!,
        ).toString();
        let deliveryStatus: 'SENT' | 'FAILED';
        try {
            await this.mail.send({
                to: invite.email,
                subject: `Convite para acessar ${invite.company.name} no Kontal`,
                text: `Olá, ${invite.name ?? 'você'}!\n\nVocê foi convidado para acessar ${invite.company.name} no Kontal.\nEntre pelo Presencia com este e-mail e aceite o convite em ${actionUrl}\n\nO convite é válido por 7 dias. Se você não reconhece esta empresa, ignore este e-mail.`,
                variables: {
                    name: invite.name ?? '',
                    company_name: invite.company.name,
                    action_url: actionUrl,
                    expires_in: '7 dias',
                },
            });
            deliveryStatus = 'SENT';
        } catch {
            deliveryStatus = 'FAILED';
        }
        await this.invitations.markDelivery(invite.id, invite.lastSentAt, deliveryStatus);
        return { id: invite.id, deliveryStatus };
    }
}
