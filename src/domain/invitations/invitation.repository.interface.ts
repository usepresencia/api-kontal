import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { Page, PageRequest } from '@/domain/pagination.js';

/** Canais pelos quais o convite é enviado. */
export type InvitationChannel = 'EMAIL' | 'WHATSAPP';

export interface InvitationInput {
    deliveryChannels?: InvitationChannel[];
    /** WhatsApp do convidado, usado no envio pelo WhatsApp. */
    phone?: string;
    email: string;
    name?: string;
    role: MembershipRole;
}
export interface InvitationRecord {
    deliveryChannels?: InvitationChannel[];
    phone?: string | null;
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
    /** sha256 do token do link; null em convite sem link. */
    claimTokenHash?: string | null;
    /** Token do link cifrado, para montar o link na entrega. */
    claimTokenCiphertext?: string | null;
}
export interface CompanyUserRow {
    deliveryChannels?: InvitationChannel[] | null;
    id: string;
    userId: string | null;
    name: string;
    email: string;
    role: MembershipRole;
    status: 'ACTIVE' | 'PENDING' | 'EXPIRED' | 'REVOKED';
    deliveryStatus: 'PENDING' | 'SENT' | 'FAILED' | null;
}
export interface IInvitationRepository {
    findById(companyId: string, id: string): Promise<InvitationRecord | null>;
    hasPending(email: string): Promise<boolean>;
    listForEmail(email: string): Promise<InvitationRecord[]>;
    listCompanyUsers(
        companyId: string,
        page: PageRequest,
        search?: string,
    ): Promise<Page<CompanyUserRow>>;
}
export const INVITATION_REPOSITORY = Symbol('IInvitationRepository');
