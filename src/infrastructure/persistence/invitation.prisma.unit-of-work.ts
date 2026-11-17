import { enqueueNotification } from './notification-enqueue.js';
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

function isTransactionConflict(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError)
        return error.code === 'P2034' || error.code === 'P2002';
    // O adaptador pg também pode expor o conflito sem convertê-lo em P2034.
    return (
        error instanceof Error &&
        error.name === 'DriverAdapterError' &&
        typeof error.cause === 'object' &&
        error.cause !== null &&
        'kind' in error.cause &&
        error.cause.kind === 'TransactionWriteConflict'
    );
}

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
        invitationByTokenHash: hash =>
            tx.companyInvitation.findUnique({ where: { claimTokenHash: hash }, include }),
        membership: (companyId, userId) =>
            tx.membership.findUnique({
                where: { companyId_userId: { companyId, userId } },
                select: { isActive: true, role: true },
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
                deliveryChannels: invitation.deliveryChannels ?? ['EMAIL'],
                phone: invitation.phone ?? null,
                name: invitation.name,
                role: invitation.role,
                invitedById: invitation.invitedById,
                status: invitation.status,
                deliveryStatus: invitation.deliveryStatus,
                expiresAt: invitation.expiresAt,
                lastSentAt: invitation.lastSentAt,
                acceptedAt: invitation.acceptedAt,
                ...(invitation.claimTokenHash !== undefined
                    ? { claimTokenHash: invitation.claimTokenHash }
                    : {}),
                ...(invitation.claimTokenCiphertext !== undefined
                    ? { claimTokenCiphertext: invitation.claimTokenCiphertext }
                    : {}),
            };
            return tx.companyInvitation.upsert({
                where: { id },
                create: { id, companyId, email, ...data },
                update: data,
                include,
            });
        },
        claimMemberPhone: async (userId, phone) => {
            await tx.user.updateMany({
                where: { id: userId, OR: [{ phone: null }, { phone: '' }] },
                data: { phone },
            });
        },
        enqueueMemberConsent: async (companyId, userId) => {
            await tx.notificationDelivery.create({
                data: {
                    companyId,
                    userId,
                    eventId: `consent:${userId}:${companyId}:${Date.now()}`,
                    type: 'CONSENT_REQUEST',
                    channel: 'WHATSAPP',
                    title: 'Pedido de consentimento',
                    description: 'Pedido para enviar avisos por WhatsApp.',
                },
            });
        },
        notify: async input => {
            await enqueueNotification(tx, input);
        },
        sendCounts: async (companyId, actorId, since) => {
            const [company, actor] = await Promise.all([
                tx.invitationSendAttempt.count({ where: { companyId, createdAt: { gt: since } } }),
                tx.invitationSendAttempt.count({ where: { actorId, createdAt: { gt: since } } }),
            ]);
            return { company, actor };
        },
        recordSend: async (invitationId, companyId, actorId, createdAt, options) => {
            const attempt = await tx.invitationSendAttempt.create({
                data: { invitationId, companyId, actorId, createdAt },
            });
            if (options?.queueDelivery === false) return;
            const invitation = await tx.companyInvitation.findUniqueOrThrow({
                where: { id: invitationId },
            });
            const recipient = await tx.user.findFirst({
                where: { email: { equals: invitation.email, mode: 'insensitive' } },
                select: { id: true },
            });
            await tx.notificationDelivery.createMany({
                data: invitation.deliveryChannels.map(channel => ({
                    eventId: attempt.id,
                    companyId,
                    userId: recipient?.id ?? null,
                    type: 'INVITATION_RECEIVED' as const,
                    title: 'Convite Kontal',
                    description: 'Convite para acessar uma empresa.',
                    channel,
                    invitationId,
                    invitationSentAt: createdAt,
                })),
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
                if (isTransactionConflict(error)) {
                    if (attempt < 3) continue;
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
