import {
    Inject,
    Injectable,
    Logger,
    OnApplicationBootstrap,
    OnModuleDestroy,
} from '@nestjs/common';
import { AsaasReconcilerService } from '@/application/asaas/asaas-reconciler.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import {
    ASAAS_WEBHOOK_EVENT_REPOSITORY,
    type IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { z } from 'zod';
import { Redis } from 'ioredis';
import type { Env } from '@/config/env.schema.js';
import { aggregateInvitationDelivery } from '@/infrastructure/persistence/invitation-delivery-status.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';
import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';

const QUEUE_NAME = 'outbound-messages';
const REMINDERS_JOB = 'reminders-daily';
const ASAAS_EVENT_JOB = 'asaas-event';
const ASAAS_RECONCILE_JOB = 'asaas-reconcile';

@Injectable()
export class BullMessageQueue implements OnApplicationBootstrap, OnModuleDestroy {
    private queue?: Queue;
    private worker?: Worker;
    private redis?: Redis;
    private timer?: ReturnType<typeof setInterval>;
    private dispatching = false;
    private readonly logger = new Logger(BullMessageQueue.name);
    constructor(
        private readonly config: ConfigService<Env, true>,
        private readonly db: PrismaService,
        private readonly delivery: MessageDeliveryService,
        private readonly reminders: ReminderSchedulerService,
        private readonly asaasEvents: AsaasEventProcessor,
        private readonly asaasReconciler: AsaasReconcilerService,
        private readonly settlementReminders: SettlementPendingNotifierService,
        @Inject(ASAAS_WEBHOOK_EVENT_REPOSITORY)
        private readonly asaasEventRows: IAsaasWebhookEventRepository,
    ) {}
    onApplicationBootstrap() {
        const url = this.config.get('REDIS_URL', { infer: true });
        if (!url || this.config.get('NODE_ENV', { infer: true }) === 'test') return;
        this.redis = new Redis(url, { maxRetriesPerRequest: null, connectTimeout: 5000 });
        this.redis.on('error', () =>
            this.logger.warn('Redis indisponível; mensagens permanecem na outbox.'),
        );
        const prefix = this.config.get('MESSAGING_QUEUE_PREFIX', { infer: true });
        this.queue = new Queue(QUEUE_NAME, { prefix, connection: this.redis });
        this.queue.on('error', () =>
            this.logger.warn('Fila de mensagens temporariamente indisponível.'),
        );
        void this.queue
            .upsertJobScheduler(
                REMINDERS_JOB,
                { pattern: '0 8 * * *', tz: 'America/Sao_Paulo' },
                { name: REMINDERS_JOB, data: {} },
            )
            .catch(() => this.logger.warn('Não foi possível agendar os lembretes diários.'));
        void this.queue
            .upsertJobScheduler(
                ASAAS_RECONCILE_JOB,
                { pattern: '0 * * * *', tz: 'America/Sao_Paulo' },
                { name: ASAAS_RECONCILE_JOB, data: {} },
            )
            .catch(() => this.logger.warn('Não foi possível agendar a conferência do Asaas.'));
        this.worker = new Worker(
            QUEUE_NAME,
            async job => {
                if (job.name === REMINDERS_JOB) {
                    await this.reminders.run(new Date());
                    return;
                }
                if (job.name === ASAAS_RECONCILE_JOB) {
                    await this.asaasReconciler.run(new Date());
                    await this.settlementReminders.remind(new Date());
                    return;
                }
                if (job.name === ASAAS_EVENT_JOB) {
                    const event = z.object({ eventRowId: z.uuid() }).safeParse(job.data as unknown);
                    if (!event.success) throw new Error('Evento inválido.');
                    await this.asaasEvents.process(event.data.eventRowId);
                    return;
                }
                const parsed = z.object({ deliveryId: z.uuid() }).safeParse(job.data as unknown);
                if (job.name !== 'deliver' || !parsed.success)
                    throw new Error('Mensagem inválida.');
                await this.delivery.deliver(parsed.data.deliveryId);
            },
            {
                prefix,
                connection: this.redis,
                concurrency: 5,
                limiter: { max: 30, duration: 1000 },
            },
        );
        this.worker.on('error', () =>
            this.logger.warn('Worker de mensagens temporariamente indisponível.'),
        );
        this.timer = setInterval(
            () =>
                void this.dispatch().catch(() =>
                    this.logger.warn('Falha ao encaminhar outbox para a fila.'),
                ),
            10_000,
        );
        this.timer.unref();
    }
    async dispatch() {
        if (this.dispatching || !this.queue || this.redis?.status !== 'ready') return;
        this.dispatching = true;
        try {
            const exhausted = await this.db.notificationDelivery.findMany({
                where: { status: 'SENDING', attempts: { gte: 3 }, lockedUntil: { lt: new Date() } },
                select: { id: true, invitationId: true, invitationSentAt: true },
                take: 50,
            });
            for (const row of exhausted)
                await this.db.$transaction(async tx => {
                    const changed = await tx.notificationDelivery.updateMany({
                        where: {
                            id: row.id,
                            status: 'SENDING',
                            attempts: { gte: 3 },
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
            const rows = await this.db.notificationDelivery.findMany({
                where: {
                    attempts: { lt: 3 },
                    OR: [
                        {
                            status: { in: ['PENDING', 'RETRYING'] },
                            availableAt: { lte: new Date() },
                        },
                        { status: 'SENDING', lockedUntil: { lt: new Date() } },
                    ],
                },
                select: { id: true },
                orderBy: { createdAt: 'asc' },
                take: 50,
            });
            for (const row of rows) {
                const id = `delivery-${row.id}`;
                const existing = await this.queue.getJob(id);
                if (existing && ['failed', 'completed'].includes(await existing.getState()))
                    await existing.remove();
                await this.queue.add(
                    'deliver',
                    { deliveryId: row.id },
                    {
                        jobId: id,
                        attempts: 3,
                        backoff: { type: 'exponential', delay: 60_000 },
                        removeOnComplete: { age: 86400, count: 1000 },
                        removeOnFail: { age: 7 * 86400, count: 1000 },
                    },
                );
            }
            for (const row of await this.asaasEventRows.pending(new Date(), 50)) {
                const id = `asaas-event-${row.id}`;
                const existing = await this.queue.getJob(id);
                if (existing && ['failed', 'completed'].includes(await existing.getState()))
                    await existing.remove();
                await this.queue.add(
                    ASAAS_EVENT_JOB,
                    { eventRowId: row.id },
                    {
                        jobId: id,
                        removeOnComplete: { age: 86400, count: 1000 },
                        removeOnFail: { age: 7 * 86400, count: 1000 },
                    },
                );
            }
        } finally {
            this.dispatching = false;
        }
    }
    async onModuleDestroy() {
        if (this.timer) clearInterval(this.timer);
        await this.worker?.close();
        await this.queue?.close();
        this.redis?.disconnect();
    }
}
