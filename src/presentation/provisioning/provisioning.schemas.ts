import { z } from 'zod';
import { MembershipRole } from '@/domain/auth/membership-role.js';
import { KONTAL_PLANS } from '@/domain/subscriptions/subscription.js';

const eventId = z.string().trim().min(1).max(128);
const email = z.string().trim().max(254).pipe(z.email());

export const grantAccessSchema = z.object({
    eventId,
    email,
    name: z.string().trim().min(1).max(255).optional(),
    companyId: z.uuid(),
    role: z.enum(MembershipRole),
});

export type GrantAccessBody = z.infer<typeof grantAccessSchema>;

export const provisionCompanySchema = z.object({
    eventId,
    name: z.string().trim().min(1).max(255),
    cnpj: z.string().trim().min(14).max(18),
    plan: z.enum(KONTAL_PLANS),
    ownerEmail: email,
    ownerName: z.string().trim().min(1).max(255).optional(),
    phone: z.string().trim().min(1).max(20).optional(),
});

export type ProvisionCompanyBody = z.infer<typeof provisionCompanySchema>;

export const revokeAccessSchema = z.object({
    eventId,
    email,
    companyId: z.uuid(),
});

export type RevokeAccessBody = z.infer<typeof revokeAccessSchema>;
