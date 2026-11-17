import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '@/domain/pagination.js';
import { pageOffset } from '@/domain/pagination.js';
import type {
    IReminderDeliveryReadRepository,
    ReminderDeliveryRow,
    ReminderDeliveryStatus,
} from '@/domain/reminders/reminder-delivery.read-repository.interface.js';
import { PrismaService } from './prisma.service.js';

/** Envios automáticos mostrados em "Envios recentes": lembretes, avisos de movimentação e pedidos de consentimento. */
const DELIVERY_TYPES = [
    'PAYABLE_DUE',
    'PAYABLE_OVERDUE',
    'RECEIVABLE_DUE',
    'RECEIVABLE_OVERDUE',
    'PAYABLE_CREATED',
    'RECEIVABLE_CREATED',
    'PAYABLE_PAID',
    'RECEIVABLE_RECEIVED',
    'CONSENT_REQUEST',
] as const;

function statusFilter(status: ReminderDeliveryStatus | null) {
    if (!status) return {};
    if (status === 'SCHEDULED') return { status: { in: ['PENDING', 'SENDING', 'RETRYING'] } };
    return { status };
}

@Injectable()
export class ReminderDeliveryReadPrismaRepository implements IReminderDeliveryReadRepository {
    constructor(private readonly db: PrismaService) {}

    async list(
        companyId: string,
        status: ReminderDeliveryStatus | null,
        request: PageRequest,
    ): Promise<Page<ReminderDeliveryRow>> {
        const where = { companyId, type: { in: [...DELIVERY_TYPES] }, ...statusFilter(status) };
        const [rows, total] = await this.db.$transaction([
            this.db.notificationDelivery.findMany({
                where,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: pageOffset(request),
                take: request.pageSize,
                select: {
                    id: true,
                    eventId: true,
                    type: true,
                    channel: true,
                    status: true,
                    failureReason: true,
                    createdAt: true,
                    availableAt: true,
                    titleRecord: { select: { description: true } },
                    user: { select: { name: true } },
                    party: { select: { name: true } },
                },
            }),
            this.db.notificationDelivery.count({ where }),
        ]);
        return {
            items: rows.map(row => ({
                id: row.id,
                eventId: row.eventId,
                type: row.type,
                channel: row.channel,
                status: row.status,
                titleDescription: row.titleRecord?.description ?? null,
                recipientName: row.user?.name ?? row.party?.name ?? null,
                failureReason: row.failureReason,
                createdAt: row.createdAt,
                availableAt: row.availableAt,
            })),
            page: request.page,
            pageSize: request.pageSize,
            total,
        };
    }
}
