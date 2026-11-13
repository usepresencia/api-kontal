import { Injectable } from '@nestjs/common';
import type {
    IWhatsAppMessageRepository,
    NewWhatsAppMessage,
} from '@/domain/whatsapp/whatsapp-message.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class WhatsAppMessagePrismaRepository implements IWhatsAppMessageRepository {
    constructor(private readonly db: PrismaService) {}
    async record(message: NewWhatsAppMessage) {
        const { providerMessageId } = message;
        if (!providerMessageId) {
            await this.db.whatsAppMessage.create({ data: message });
            return;
        }
        await this.db.whatsAppMessage.upsert({
            where: {
                connectionId_providerMessageId: {
                    connectionId: message.connectionId,
                    providerMessageId,
                },
            },
            create: message,
            update: {},
        });
    }
    async conversation(
        companyId: string,
        connectionId: string,
        contactPhone: string,
        limit: number,
    ) {
        const rows = await this.db.whatsAppMessage.findMany({
            where: { companyId, connectionId, contactPhone },
            orderBy: { sentAt: 'desc' },
            take: limit,
            select: { id: true, direction: true, kind: true, body: true, sentAt: true },
        });
        return rows.reverse();
    }
}
