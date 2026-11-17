import type { MembershipRole } from '@/domain/auth/membership-role.js';
import type { InvitationRecord } from './invitation.repository.interface.js';
import type { NotificationInput } from '@/domain/notifications/notification.repository.interface.js';
export interface InvitationTransaction {
    company(companyId: string): Promise<{ name: string; isActive: boolean } | null>;
    memberExists(companyId: string, email: string): Promise<boolean>;
    recipient(email: string): Promise<{ id: string; isPlatformUser: boolean } | null>;
    invitation(id: string, companyId?: string): Promise<InvitationRecord | null>;
    invitationByEmail(companyId: string, email: string): Promise<InvitationRecord | null>;
    invitationByTokenHash(hash: string): Promise<InvitationRecord | null>;
    membership(
        companyId: string,
        userId: string,
    ): Promise<{ isActive: boolean; role: MembershipRole } | null>;
    grant(companyId: string, userId: string, role: MembershipRole, joinedAt: Date): Promise<void>;
    save(invitation: InvitationRecord): Promise<InvitationRecord>;
    notify(input: NotificationInput): Promise<void>;
    sendCounts(
        companyId: string,
        actorId: string,
        since: Date,
    ): Promise<{ company: number; actor: number }>;
    recordSend(
        invitationId: string,
        companyId: string,
        actorId: string,
        createdAt: Date,
        options?: { queueDelivery: boolean },
    ): Promise<void>;
}
export interface IInvitationUnitOfWork {
    transaction<T>(run: (tx: InvitationTransaction) => Promise<T>): Promise<T>;
}
export const INVITATION_UNIT_OF_WORK = Symbol('IInvitationUnitOfWork');
