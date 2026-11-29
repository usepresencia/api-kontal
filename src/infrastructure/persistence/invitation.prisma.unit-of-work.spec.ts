import { Prisma } from '@prisma/client';
import type { PrismaService } from './prisma.service.js';
import { InvitationPrismaUnitOfWork } from './invitation.prisma.unit-of-work.js';

function adapterError(kind: string) {
    const error = new Error(kind, { cause: { kind } });
    error.name = 'DriverAdapterError';
    return error;
}

it('repete o conflito de escrita exposto diretamente pelo adaptador PostgreSQL', async () => {
    const transaction = vi
        .fn()
        .mockRejectedValueOnce(adapterError('TransactionWriteConflict'))
        .mockResolvedValueOnce('accepted');
    const unit = new InvitationPrismaUnitOfWork({
        $transaction: transaction,
    } as unknown as PrismaService);
    await expect(unit.transaction(async () => 'accepted')).resolves.toBe('accepted');
    expect(transaction).toHaveBeenCalledTimes(2);
});

it('limita as tentativas do conflito do adaptador e devolve conflito seguro', async () => {
    const transaction = vi.fn().mockRejectedValue(adapterError('TransactionWriteConflict'));
    const unit = new InvitationPrismaUnitOfWork({
        $transaction: transaction,
    } as unknown as PrismaService);
    await expect(unit.transaction(async () => null)).rejects.toMatchObject({
        code: 'INVITATION_CONFLICT',
    });
    expect(transaction).toHaveBeenCalledTimes(4);
});

it.each([adapterError('ConnectionClosed'), new Error('TransactionWriteConflict')])(
    'não repete nem transforma erros que não são conflitos de transação',
    async error => {
        const transaction = vi.fn().mockRejectedValue(error);
        const unit = new InvitationPrismaUnitOfWork({
            $transaction: transaction,
        } as unknown as PrismaService);
        await expect(unit.transaction(async () => null)).rejects.toBe(error);
        expect(transaction).toHaveBeenCalledTimes(1);
    },
);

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
it('busca o convite pelo hash do token e grava os campos do token', async () => {
    const companyInvitation = {
        findUnique: vi.fn().mockResolvedValue({ id: 'i1', claimTokenCiphertext: 'c' }),
        upsert: vi.fn().mockResolvedValue({ id: 'i1' }),
    };
    const unit = new InvitationPrismaUnitOfWork({
        $transaction: (run: (tx: unknown) => unknown) => run({ companyInvitation }),
    } as unknown as PrismaService);
    await unit.transaction(async tx => {
        expect(await tx.invitationByTokenHash('h')).toMatchObject({ claimTokenCiphertext: 'c' });
        await tx.save({
            id: 'i1',
            companyId: 'c1',
            email: 'a@x.test',
            name: null,
            role: 'OPERATIONAL',
            status: 'PENDING',
            deliveryStatus: 'PENDING',
            expiresAt: new Date(),
            lastSentAt: new Date(),
            invitedById: 'u1',
            acceptedAt: null,
            company: { name: 'X' },
            claimTokenHash: 'h2',
            claimTokenCiphertext: 'c2',
        });
    });
    expect(companyInvitation.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { claimTokenHash: 'h' } }),
    );
    expect(companyInvitation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
            update: expect.objectContaining({ claimTokenHash: 'h2', claimTokenCiphertext: 'c2' }),
        }),
    );
});
it('o telefone do convite só é gravado em quem ainda não tem telefone', async () => {
    const user = { updateMany: vi.fn().mockResolvedValue({ count: 0 }) };
    const unit = new InvitationPrismaUnitOfWork({
        $transaction: (run: (tx: unknown) => unknown) => run({ user }),
    } as unknown as PrismaService);
    await unit.transaction(async tx => tx.claimMemberPhone('u1', '5511988887777'));
    expect(user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', OR: [{ phone: null }, { phone: '' }] },
        data: { phone: '5511988887777' },
    });
});
