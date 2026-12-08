import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';
import type { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import type { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import { BullMessageQueue } from './bull-message-queue.js';
import { MessageJobHandler } from './message-job.handler.js';
import { OutboxDispatcher } from './outbox-dispatcher.js';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

const redisUrl = process.env.TEST_REDIS_URL;
it.skipIf(!redisUrl)(
    'consome pelo Redis, deduplica jobs e retoma uma outbox pendente',
    async () => {
        const url = new URL(redisUrl!);
        if (!['127.0.0.1', 'localhost'].includes(url.hostname))
            throw new Error('Redis local obrigatório.');
        const prefix = `kontal-test-${randomUUID()}`;
        const id = randomUUID();
        const db = {
            notificationDelivery: {
                updateMany: vi.fn().mockResolvedValue({ count: 0 }),
                findMany: vi
                    .fn()
                    .mockImplementation(async (query: { where: { status?: string } }) =>
                        query.where.status === 'SENDING' ? [] : [{ id }],
                    ),
            },
        };
        const delivered = vi.fn().mockImplementation(async () => {
            db.notificationDelivery.findMany.mockResolvedValue([]);
        });
        const values: Record<string, unknown> = {
            REDIS_URL: redisUrl,
            NODE_ENV: 'development',
            MESSAGING_QUEUE_PREFIX: prefix,
        };
        const service = new BullMessageQueue(
            { get: (key: string) => values[key] } as ConfigService<Env, true>,
            new MessageJobHandler(
                { deliver: delivered } as unknown as MessageDeliveryService,
                { run: vi.fn() } as unknown as ReminderSchedulerService,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            ),
            new OutboxDispatcher(
                db as unknown as PrismaService,
                { pending: vi.fn().mockResolvedValue([]) } as never,
            ),
        );
        const redis = new Redis(redisUrl!, { maxRetriesPerRequest: null });
        const queue = new Queue('outbound-messages', { connection: redis, prefix });
        try {
            await queue.waitUntilReady();
            await redis.ping();
            // Nenhum job existe até que o dispatcher leia a outbox persistida.
            expect(await queue.count()).toBe(0);
            service.onApplicationBootstrap();
            await vi.waitFor(
                async () => {
                    await service.dispatch();
                    expect(delivered).toHaveBeenCalledWith(id);
                },
                { timeout: 5000, interval: 30 },
            );
            const job = await queue.getJob(`delivery-${id}`);
            expect(job?.data).toEqual({ deliveryId: id });
            expect(job?.opts.attempts).toBe(3);
            expect(job?.opts.backoff).toMatchObject({ type: 'exponential', delay: 60_000 });
            // Dois dispatchers e a outbox apontam para a mesma identidade de job.
            await Promise.all([
                queue.add('deliver', { deliveryId: id }, { jobId: `delivery-${id}` }),
                queue.add('deliver', { deliveryId: id }, { jobId: `delivery-${id}` }),
            ]);
            expect(await queue.getJobCounts('completed')).toMatchObject({ completed: 1 });
            expect(delivered).toHaveBeenCalledTimes(1);
            const retryId = randomUUID();
            db.notificationDelivery.findMany.mockImplementation(
                async (query: { where: { status?: string } }) =>
                    query.where.status === 'SENDING' ? [] : [{ id: retryId }],
            );
            delivered.mockImplementationOnce(async () => {
                throw new Error('Falha temporária no envio da mensagem.');
            });
            await service.dispatch();
            await vi.waitFor(
                async () =>
                    expect(await (await queue.getJob(`delivery-${retryId}`))?.getState()).toBe(
                        'delayed',
                    ),
                { timeout: 5000 },
            );
            const retry = await queue.getJob(`delivery-${retryId}`);
            expect(retry?.attemptsMade).toBe(1);
            // Antecipar somente o relógio da fila evita esperar 60 segundos neste teste.
            await retry!.promote();
            await vi.waitFor(
                async () =>
                    expect(await (await queue.getJob(`delivery-${retryId}`))?.getState()).toBe(
                        'completed',
                    ),
                { timeout: 5000 },
            );
            expect(delivered).toHaveBeenCalledTimes(3);
        } finally {
            await service.onModuleDestroy();
            await queue.obliterate({ force: true });
            await queue.close();
            redis.disconnect();
        }
    },
);
