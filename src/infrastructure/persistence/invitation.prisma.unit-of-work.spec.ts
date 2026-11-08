import { Prisma } from '@prisma/client';
import type { PrismaService } from './prisma.service.js';
import { InvitationPrismaUnitOfWork } from './invitation.prisma.unit-of-work.js';
it.each(['P2002', 'P2034'])(
    'repete transação %s para reavaliar o estado após concorrência',
    async code => {
        const transaction = vi
            .fn()
            .mockRejectedValueOnce(
                new Prisma.PrismaClientKnownRequestError('concurrent', {
                    code,
                    clientVersion: '7',
                }),
            )
            .mockResolvedValueOnce('accepted');
        const unit = new InvitationPrismaUnitOfWork({
            $transaction: transaction,
        } as unknown as PrismaService);
        await expect(unit.transaction(async () => 'accepted')).resolves.toBe('accepted');
        expect(transaction).toHaveBeenCalledTimes(2);
        expect(transaction).toHaveBeenLastCalledWith(expect.any(Function), {
            isolationLevel: 'Serializable',
        });
    },
);
it('limita retries e devolve conflito seguro', async () => {
    const transaction = vi.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('concurrent', {
            code: 'P2034',
            clientVersion: '7',
        }),
    );
    const unit = new InvitationPrismaUnitOfWork({
        $transaction: transaction,
    } as unknown as PrismaService);
    await expect(unit.transaction(async () => null)).rejects.toMatchObject({
        code: 'INVITATION_CONFLICT',
    });
    expect(transaction).toHaveBeenCalledTimes(4);
});
