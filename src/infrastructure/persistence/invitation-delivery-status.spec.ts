import type { Prisma } from '@prisma/client';
import { aggregateInvitationDelivery } from './invitation-delivery-status.js';

const status = (...statuses: string[]) =>
    aggregateInvitationDelivery(
        {
            notificationDelivery: {
                findMany: async () => statuses.map(value => ({ status: value })),
            },
        } as unknown as Prisma.TransactionClient,
        'i1',
        new Date(),
    );

it('é enviado quando algum canal enviou, mesmo com outro falho ou pendente', async () => {
    expect(await status('SENT', 'FAILED')).toBe('SENT');
    expect(await status('SENT', 'RETRYING')).toBe('SENT');
});

it('só é falho quando todos os canais terminaram sem sucesso', async () => {
    expect(await status('FAILED', 'CANCELLED')).toBe('FAILED');
    expect(await status('FAILED', 'RETRYING')).toBe('PENDING');
});

it('fica pendente enquanto houver canal em andamento ou sem entregas', async () => {
    expect(await status('PENDING', 'SENDING')).toBe('PENDING');
    expect(await status()).toBe('PENDING');
});
