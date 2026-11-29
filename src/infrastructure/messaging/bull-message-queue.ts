import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '@/config/env.schema.js';
import { MessageJobHandler } from './message-job.handler.js';
import { ASAAS_RECONCILE_JOB, QUEUE_NAME, REMINDERS_JOB } from './message-jobs.js';
import { OutboxDispatcher } from './outbox-dispatcher.js';

/** Fila BullMQ das mensagens de saída: agenda os jobs recorrentes e consome a fila no worker. */
@Injectable()
export class BullMessageQueue implements OnApplicationBootstrap, OnModuleDestroy {
    private queue?: Queue;
    private worker?: Worker;
    private redis?: Redis;
    private timer?: ReturnType<typeof setInterval>;
    private readonly logger = new Logger(BullMessageQueue.name);
    constructor(
        private readonly config: ConfigService<Env, true>,
        private readonly handler: MessageJobHandler,
        private readonly outbox: OutboxDispatcher,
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
        this.worker = new Worker(QUEUE_NAME, job => this.handler.handle(job), {
            prefix,
            connection: this.redis,
            concurrency: 5,
            limiter: { max: 30, duration: 1000 },
        });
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
    /** Leva da outbox para a fila o que está pendente, se a fila estiver pronta. */
    async dispatch() {
        if (!this.queue || this.redis?.status !== 'ready') return;
        await this.outbox.dispatch(this.queue);
    }
    async onModuleDestroy() {
        if (this.timer) clearInterval(this.timer);
        await this.worker?.close();
        await this.queue?.close();
        this.redis?.disconnect();
    }
}
