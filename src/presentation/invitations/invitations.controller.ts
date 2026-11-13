import { pageQuerySchema } from '@/presentation/common/page-query.schema.js';
import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    Query,
    ParseUUIDPipe,
    Post,
    UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { InvitationsService } from '@/application/invitations/invitations.service.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import { CurrentUser } from '@/infrastructure/auth/current-user.decorator.js';
import { InviteeAccess } from '@/infrastructure/auth/invitee-access.decorator.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantContext } from '@/infrastructure/auth/tenant-context.decorator.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const inviteFields = z.strictObject({
    deliveryChannels: z
        .array(z.enum(['EMAIL', 'WHATSAPP']))
        .min(1)
        .max(2)
        .transform(channels => [...new Set(channels)])
        .default(['EMAIL']),
    email: z
        .string()
        .trim()
        .pipe(z.email().max(255))
        .transform(value => value.trim().toLowerCase()),
    name: z.string().trim().max(100).optional(),
    phone: z
        .string()
        .trim()
        .max(30)
        .regex(/^\+?[\d\s().-]*$/)
        .optional(),
    role: z.enum(['OWNER', 'OPERATIONAL', 'ACCOUNTANT', 'SUPPORT']),
});
export const inviteBodySchema = inviteFields.superRefine((body, ctx) => {
    if (body.deliveryChannels.includes('WHATSAPP') && !normalizeWhatsAppPhone(body.phone))
        ctx.addIssue({
            code: 'custom',
            path: ['phone'],
            message: 'Informe um WhatsApp válido para enviar o convite.',
        });
});

const companyUsersQuerySchema = pageQuerySchema.extend({
    search: z.string().trim().max(100).optional(),
});
type CompanyUsersQuery = z.infer<typeof companyUsersQuerySchema>;

@Controller('company')
@UseGuards(TenantIsolationGuard, RolesGuard)
export class CompanyInvitationsController {
    constructor(private readonly invitations: InvitationsService) {}
    @Get('users')
    list(
        @TenantId() companyId: string,
        @Query(new ZodValidationPipe(companyUsersQuerySchema)) query: CompanyUsersQuery,
    ) {
        return this.invitations.listCompany(
            companyId,
            { page: query.page, pageSize: query.pageSize },
            query.search,
        );
    }
    @Post('invitations')
    @Roles('OWNER')
    create(
        @TenantContext() ctx: ResolvedTenantCtx,
        @Body(new ZodValidationPipe(inviteBodySchema)) body: z.infer<typeof inviteBodySchema>,
    ) {
        return this.invitations.create(ctx, body);
    }
    @Post('invitations/:id/resend')
    @Roles('OWNER')
    @HttpCode(200)
    resend(@TenantContext() ctx: ResolvedTenantCtx, @Param('id', ParseUUIDPipe) id: string) {
        return this.invitations.resend(ctx, id);
    }
    @Delete('invitations/:id')
    @Roles('OWNER')
    @HttpCode(204)
    revoke(@TenantContext() ctx: ResolvedTenantCtx, @Param('id', ParseUUIDPipe) id: string) {
        return this.invitations.revoke(ctx, id);
    }
}

@Controller('invitations')
@InviteeAccess()
export class MyInvitationsController {
    constructor(private readonly invitations: InvitationsService) {}
    @Get()
    async list(@CurrentUser() user: SessionUser) {
        return (await this.invitations.listMine(user)).map(invite => ({
            id: invite.id,
            companyName: invite.company.name,
            role: invite.role,
            expiresAt: invite.expiresAt,
        }));
    }
    @Post(':id/accept')
    @HttpCode(200)
    accept(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
        return this.invitations.accept(id, user);
    }
}
