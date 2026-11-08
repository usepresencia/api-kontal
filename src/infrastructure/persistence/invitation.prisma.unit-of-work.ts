import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    IInvitationUnitOfWork,
    InvitationTransaction,
} from '@/domain/invitations/invitation-unit-of-work.interface.js';
import { PrismaService } from './prisma.service.js';
const include = { company: { select: { name: true } } } as const;

function transactionAdapter(tx: Prisma.TransactionClient): InvitationTransaction {
    return {
        company: id =>
            tx.company.findUnique({ where: { id }, select: { name: true, isActive: true } }),
        memberExists: async (companyId, email) =>
            (await tx.membership.count({
                where: {
                    companyId,
                    isActive: true,
                    user: { email: { equals: email, mode: 'insensitive' } },
                },
            })) > 0,
        recipient: async email => {
            const user = await tx.user.findFirst({
                where: { email: { equals: email, mode: 'insensitive' } },
                select: { id: true, platformAccess: { select: { role: true } } },
            });
            return user ? { id: user.id, isPlatformUser: user.platformAccess !== null } : null;
        },
        invitation: (id, companyId) =>
            tx.companyInvitation.findFirst({
                where: { id, ...(companyId ? { companyId } : {}) },
                include,
            }),
        invitationByEmail: (companyId, email) =>
            tx.companyInvitation.findUnique({
                where: { companyId_email: { companyId, email } },
                include,
            }),
        membership: (companyId, userId) =>
            tx.membership.findUnique({
                where: { companyId_userId: { companyId, userId } },
                select: { isActive: true },
            }),
        grant: async (companyId, userId, role, joinedAt) => {
            await tx.membership.upsert({
                where: { companyId_userId: { companyId, userId } },
                create: { companyId, userId, role, joinedAt, source: 'INVITATION' },
                update: { role, joinedAt, source: 'INVITATION', isActive: true },
            });
        },
        save: invitation => {
            const { id, companyId, email } = invitation;
            const data = {
                name: invitation.name,
                role: invitation.role,
                invitedById: invitation.invitedById,
                status: invitation.status,
                deliveryStatus: invitation.deliveryStatus,
                expiresAt: invitation.expiresAt,
                lastSentAt: invitation.lastSentAt,
                acceptedAt: invitation.acceptedAt,
            };
            return tx.companyInvitation.upsert({
                where: { id },
                create: { id, companyId, email, ...data },
                update: data,
                include,
            });
        },
        notify: async input => {
            await tx.notification.create({ data: input });
        },
        sendCounts: async (companyId, actorId, since) => {
            const [company, actor] = await Promise.all([
                tx.invitationSendAttempt.count({ where: { companyId, createdAt: { gt: since } } }),
                tx.invitationSendAttempt.count({ where: { actorId, createdAt: { gt: since } } }),
            ]);
            return { company, actor };
        },
        recordSend: async (invitationId, companyId, actorId, createdAt) => {
            await tx.invitationSendAttempt.create({
                data: { invitationId, companyId, actorId, createdAt },
            });
        },
    };
}
@Injectable()
export class InvitationPrismaUnitOfWork implements IInvitationUnitOfWork {
    constructor(private readonly db: PrismaService) {}
    async transaction<T>(run: (tx: InvitationTransaction) => Promise<T>): Promise<T> {
        for (let attempt = 0; ; attempt++) {
            try {
                return await this.db.$transaction(tx => run(transactionAdapter(tx)), {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                });
            } catch (error) {
                if (error instanceof Prisma.PrismaClientKnownRequestError) {
                    if ((error.code === 'P2034' || error.code === 'P2002') && attempt < 3) continue;
                    if (error.code === 'P2002' || error.code === 'P2034')
                        throw new DomainError(
                            ErrorCode.INVITATION_CONFLICT,
                            'O convite mudou durante a operação. Atualize e tente novamente.',
                        );
                }
                throw error;
            }
        }
    }
}
