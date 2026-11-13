import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
    AsaasWebhookEventRecord,
    IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import { EVENT_MAX_ATTEMPTS, isDueForRetry } from '@/domain/asaas/event-retry.js';
import { PrismaService } from './prisma.service.js';

const select = {
    id: true,
    integrationId: true,
    eventId: true,
    type: true,
    asaasPaymentId: true,
    attempts: true,
    lastAttemptAt: true,
    processedAt: true,
} as const;

@Injectable()
export class AsaasWebhookEventPrismaRepository implements IAsaasWebhookEventRepository {
    constructor(private readonly db: PrismaService) {}

    async record(
        integrationId: string,
        event: { eventId: string; type: string; asaasPaymentId: string },
    ): Promise<AsaasWebhookEventRecord | null> {
        try {
            return await this.db.asaasWebhookEvent.create({
                data: { integrationId, ...event },
                select,
            });
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
                return null;
            throw error;
        }
    }

    findById(id: string) {
        return this.db.asaasWebhookEvent.findUnique({ where: { id }, select });
    }

    async pending(now: Date, limit: number) {
        const rows = await this.db.asaasWebhookEvent.findMany({
            where: { processedAt: null, attempts: { lt: EVENT_MAX_ATTEMPTS } },
            orderBy: { receivedAt: 'asc' },
            take: limit * 4,
            select,
        });
        return rows
            .filter(row => isDueForRetry(row.attempts, row.lastAttemptAt, now))
            .slice(0, limit);
    }

    async startAttempt(id: string) {
        await this.db.asaasWebhookEvent.update({
            where: { id },
            data: { attempts: { increment: 1 }, lastAttemptAt: new Date() },
        });
    }

    async markProcessed(id: string) {
        await this.db.asaasWebhookEvent.update({
            where: { id },
            data: { processedAt: new Date() },
        });
    }
}
