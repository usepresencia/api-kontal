import type { Prisma } from '@prisma/client';

/**
 * Situação do envio do convite somando os canais: enviado se algum canal enviou, falho quando todos
 * terminaram sem sucesso e pendente enquanto houver canal em andamento.
 */
export async function aggregateInvitationDelivery(
    tx: Prisma.TransactionClient,
    invitationId: string,
    sentAt: Date,
): Promise<'SENT' | 'FAILED' | 'PENDING'> {
    const rows = await tx.notificationDelivery.findMany({
        where: { invitationId, invitationSentAt: sentAt },
        select: { status: true },
    });
    if (rows.some(row => row.status === 'SENT')) return 'SENT';
    if (rows.length > 0 && rows.every(row => ['FAILED', 'CANCELLED'].includes(row.status)))
        return 'FAILED';
    return 'PENDING';
}
