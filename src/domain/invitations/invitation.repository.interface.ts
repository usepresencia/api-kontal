import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { Page, PageRequest } from '@/domain/pagination.js';

export interface InvitationInput {
    email: string;
    name?: string;
    role: MembershipRole;
}
export interface InvitationRecord {
    id: string;
    companyId: string;
    email: string;
    name: string | null;
    role: MembershipRole;
    status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
    deliveryStatus: 'PENDING' | 'SENT' | 'FAILED';
    expiresAt: Date;
    lastSentAt: Date;
    invitedById: string;
    acceptedAt: Date | null;
    company: { name: string };
}
export interface CompanyUserRow {
    id: string;
    userId: string | null;
    name: string;
    email: string;
    role: MembershipRole;
    status: 'ACTIVE' | 'PENDING' | 'EXPIRED' | 'REVOKED';
    deliveryStatus: 'PENDING' | 'SENT' | 'FAILED' | null;
}
export interface IInvitationRepository {
    hasPending(email: string): Promise<boolean>;
    listForEmail(email: string): Promise<InvitationRecord[]>;
    listCompanyUsers(
        companyId: string,
        page: PageRequest,
        search?: string,
    ): Promise<Page<CompanyUserRow>>;
    markDelivery(id: string, lastSentAt: Date, status: 'SENT' | 'FAILED'): Promise<void>;
}
export const INVITATION_REPOSITORY = Symbol('IInvitationRepository');
