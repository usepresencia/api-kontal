import { Injectable } from '@nestjs/common';
import type { AutoReplyKind } from '@/domain/whatsapp/default-templates.js';
import type {
    AutoReply,
    IWhatsAppAutoReplyRepository,
} from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class WhatsAppAutoReplyPrismaRepository implements IWhatsAppAutoReplyRepository {
    constructor(private readonly db: PrismaService) {}

    find(companyId: string, kind: AutoReplyKind): Promise<AutoReply | null> {
        return this.db.whatsAppAutoReply.findUnique({
            where: { companyId_kind: { companyId, kind } },
            select: { text: true, button: true },
        });
    }

    async seedMissing(companyId: string, replies: Record<AutoReplyKind, AutoReply>): Promise<void> {
        await this.db.whatsAppAutoReply.createMany({
            data: (Object.keys(replies) as AutoReplyKind[]).map(kind => ({
                companyId,
                kind,
                text: replies[kind].text,
                button: replies[kind].button,
            })),
            skipDuplicates: true,
        });
    }

    async save(companyId: string, kind: AutoReplyKind, reply: AutoReply): Promise<void> {
        await this.db.whatsAppAutoReply.upsert({
            where: { companyId_kind: { companyId, kind } },
            create: { companyId, kind, text: reply.text, button: reply.button },
            update: { text: reply.text, button: reply.button },
        });
    }
}
