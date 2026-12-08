import { ReminderSchedulePrismaRepository } from '@/infrastructure/persistence/reminder-schedule.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

function makeRepo(preference: unknown = null) {
    const tx = {
        notificationPreference: { findUnique: vi.fn().mockResolvedValue(preference) },
        notification: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
        notificationDelivery: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const db = { $transaction: vi.fn(async (run: (t: typeof tx) => unknown) => run(tx)) };
    return { tx, repo: new ReminderSchedulePrismaRepository(db as unknown as PrismaService) };
}

const input = {
    companyId: 'c1',
    userId: 'u1',
    type: 'MOVEMENT_PENDING' as const,
    title: 'Movimentação do banco aguardando decisão',
    description: 'Pagador não identificado · R$ 150,00',
    eventId: 'movement-pending:m1:2026-12-07:u1',
};

describe('ReminderSchedulePrismaRepository.enqueue', () => {
    it('aviso sem título grava notificação e entrega com título e vencimento nulos', async () => {
        const { repo, tx } = makeRepo();
        expect(await repo.enqueue(input)).toBe(1);
        expect(tx.notification.createMany.mock.calls[0][0].data[0]).toMatchObject({
            type: 'MOVEMENT_PENDING',
            titleId: null,
        });
        expect(tx.notificationDelivery.createMany).toHaveBeenCalledTimes(1);
        expect(tx.notificationDelivery.createMany.mock.calls[0][0].data[0]).toMatchObject({
            channel: 'EMAIL',
            titleId: null,
            expirationSnapshot: null,
        });
    });

    it('respeita a preferência do dono: sem e-mail nem WhatsApp, só o sino', async () => {
        const { repo, tx } = makeRepo({ inApp: true, email: false, whatsapp: false });
        expect(await repo.enqueue(input)).toBe(0);
        expect(tx.notification.createMany).toHaveBeenCalledTimes(1);
        expect(tx.notificationDelivery.createMany).not.toHaveBeenCalled();
    });
});
