import { EmailAccessPrismaRepository } from './email-access.prisma.repository.js';

const tx = {
    emailAccessGrant: { create: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    user: { findFirst: vi.fn() },
    company: { findFirst: vi.fn() },
};
const db = { ...tx, $transaction: vi.fn(async run => run(tx)) };
const repository = new EmailAccessPrismaRepository(db as never);
beforeEach(() => {
    vi.clearAllMocks();
    tx.emailAccessGrant.updateMany.mockResolvedValue({ count: 1 });
    tx.emailAccessGrant.findUniqueOrThrow.mockResolvedValue({
        userId: 'user',
        email: 'ana@test.com',
        companyId: 'company',
        path: '/home',
    });
    tx.user.findFirst.mockResolvedValue({ firebaseUid: 'uid', email: 'ana@test.com' });
    tx.company.findFirst.mockResolvedValue({ id: 'company' });
});

it('reivindica o token atomicamente com validade e uso único antes de consultar a identidade', async () => {
    const now = new Date();
    expect(await repository.consume('hash', now)).toMatchObject({
        firebaseUid: 'uid',
        companyId: 'company',
        path: '/home',
    });
    expect(tx.emailAccessGrant.updateMany).toHaveBeenCalledWith({
        where: { tokenHash: 'hash', usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
    });
    expect(tx.user.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
            where: {
                id: 'user',
                email: 'ana@test.com',
                OR: [
                    { memberships: { some: { companyId: 'company', isActive: true } } },
                    { platformAccess: { role: { in: ['INTERNAL_ADMIN', 'INTERNAL_BILLING'] } } },
                ],
            },
        }),
    );
});
it('não devolve identidade quando outro resgate já consumiu o token ou ele expirou', async () => {
    tx.emailAccessGrant.updateMany.mockResolvedValue({ count: 0 });
    expect(await repository.consume('hash', new Date())).toBeNull();
    expect(tx.user.findFirst).not.toHaveBeenCalled();
});
it.each(['user', 'company'] as const)(
    'recusa acesso se %s perdeu o acesso ou foi desativado',
    async field => {
        tx[field].findFirst.mockResolvedValue(null);
        expect(await repository.consume('hash', new Date())).toBeNull();
    },
);
