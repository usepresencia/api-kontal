import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
    AsaasWebhookEventRecord,
    IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import { PrismaService } from './prisma.service.js';

const select = {
    id: true,
    integrationId: true,
    eventId: true,
    type: true,
    asaasPaymentId: true,
    attempts: true,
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

    pending(maxAttempts: number, limit: number) {
        return this.db.asaasWebhookEvent.findMany({
            where: { processedAt: null, attempts: { lt: maxAttempts } },
            orderBy: { receivedAt: 'asc' },
            take: limit,
            select,
        });
    }

    async startAttempt(id: string) {
        await this.db.asaasWebhookEvent.update({
            where: { id },
            data: { attempts: { increment: 1 } },
        });
    }

    async markProcessed(id: string) {
        await this.db.asaasWebhookEvent.update({
            where: { id },
            data: { processedAt: new Date() },
        });
    }
}
