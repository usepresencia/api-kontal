import { Inject, Injectable } from '@nestjs/common';
import type { JobsOptions, Queue } from 'bullmq';
import {
    ASAAS_WEBHOOK_EVENT_REPOSITORY,
    type IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import { aggregateInvitationDelivery } from '@/infrastructure/persistence/invitation-delivery-status.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';
import { ASAAS_EVENT_JOB, DELIVER_JOB } from './message-jobs.js';

const MAX_ATTEMPTS = 3;
const BATCH = 50;
const KEEP_OPTIONS: JobsOptions = {
    removeOnComplete: { age: 86400, count: 1000 },
    removeOnFail: { age: 7 * 86400, count: 1000 },
};

/** Leva da outbox para a fila as entregas e os eventos do Asaas que ainda não foram processados. */
@Injectable()
export class OutboxDispatcher {
    private dispatching = false;

    constructor(
        private readonly db: PrismaService,
        @Inject(ASAAS_WEBHOOK_EVENT_REPOSITORY)
        private readonly asaasEventRows: IAsaasWebhookEventRepository,
    ) {}

    /** Encerra as entregas esgotadas e enfileira as pendentes; ignora a chamada se outra está em curso. */
    async dispatch(queue: Queue): Promise<void> {
        if (this.dispatching) return;
        this.dispatching = true;
        try {
            await this.failExhausted();
            await this.enqueueDeliveries(queue);
            await this.enqueueAsaasEvents(queue);
        } finally {
            this.dispatching = false;
        }
    }

    /** Marca como falha as entregas que gastaram as tentativas com o bloqueio vencido. */
    private async failExhausted(): Promise<void> {
        const exhausted = await this.db.notificationDelivery.findMany({
            where: {
                status: 'SENDING',
                attempts: { gte: MAX_ATTEMPTS },
                lockedUntil: { lt: new Date() },
            },
            select: { id: true, invitationId: true, invitationSentAt: true },
            take: BATCH,
        });
        for (const row of exhausted)
            await this.db.$transaction(async tx => {
                const changed = await tx.notificationDelivery.updateMany({
                    where: {
                        id: row.id,
                        status: 'SENDING',
                        attempts: { gte: MAX_ATTEMPTS },
                        lockedUntil: { lt: new Date() },
                    },
                    data: {
                        status: 'FAILED',
                        lockedUntil: null,
                        failureReason: 'Não foi possível enviar depois de três tentativas.',
                    },
                });
                if (changed.count && row.invitationId)
                    await tx.companyInvitation.updateMany({
                        where: { id: row.invitationId, lastSentAt: row.invitationSentAt! },
                        data: {
                            deliveryStatus: await aggregateInvitationDelivery(
                                tx,
                                row.invitationId,
                                row.invitationSentAt!,
                            ),
                        },
                    });
            });
    }

    private async enqueueDeliveries(queue: Queue): Promise<void> {
        const rows = await this.db.notificationDelivery.findMany({
            where: {
                attempts: { lt: MAX_ATTEMPTS },
                OR: [
                    { status: { in: ['PENDING', 'RETRYING'] }, availableAt: { lte: new Date() } },
                    { status: 'SENDING', lockedUntil: { lt: new Date() } },
                ],
            },
            select: { id: true },
            orderBy: { createdAt: 'asc' },
            take: BATCH,
        });
        for (const row of rows)
            await this.enqueue(
                queue,
                `delivery-${row.id}`,
                DELIVER_JOB,
                { deliveryId: row.id },
                {
                    attempts: MAX_ATTEMPTS,
                    backoff: { type: 'exponential', delay: 60_000 },
                    ...KEEP_OPTIONS,
                },
            );
    }

    private async enqueueAsaasEvents(queue: Queue): Promise<void> {
        for (const row of await this.asaasEventRows.pending(new Date(), BATCH))
            await this.enqueue(
                queue,
                `asaas-event-${row.id}`,
                ASAAS_EVENT_JOB,
                { eventRowId: row.id },
                KEEP_OPTIONS,
            );
    }

    /** Adiciona o job pelo id, descartando antes o anterior que já terminou ou falhou. */
    private async enqueue(
        queue: Queue,
        jobId: string,
        name: string,
        data: object,
        options: JobsOptions,
    ): Promise<void> {
        const existing = await queue.getJob(jobId);
        if (existing && ['failed', 'completed'].includes(await existing.getState()))
            await existing.remove();
        await queue.add(name, data, { jobId, ...options });
    }
}
