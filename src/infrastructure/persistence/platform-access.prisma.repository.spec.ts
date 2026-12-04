import { PlatformRole } from '@/domain/auth/platform-role.js';
import { PlatformAccessEntity } from '@/domain/entities/platform-access.entity.js';
import { PlatformAccessPrismaRepository } from '@/infrastructure/persistence/platform-access.prisma.repository.js';
import type { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

const access = PlatformAccessEntity.create({ userId: 'u1', role: PlatformRole.INTERNAL_ADMIN });

function makeRepo(platformAccess: Record<string, ReturnType<typeof vi.fn>>) {
    return new PlatformAccessPrismaRepository({ platformAccess } as unknown as PrismaService);
}

describe('PlatformAccessPrismaRepository.save', () => {
    it('cria ou troca o papel com um upsert pelo usuário', async () => {
        const upsert = vi.fn().mockResolvedValue({});
        await makeRepo({ upsert }).save(access);
        expect(upsert).toHaveBeenCalledWith({
            where: { userId: 'u1' },
            create: { userId: 'u1', role: 'INTERNAL_ADMIN' },
            update: { role: 'INTERNAL_ADMIN' },
        });
    });

    it('propaga o erro do banco', async () => {
        const boom = new Error('db down');
        await expect(
            makeRepo({ upsert: vi.fn().mockRejectedValue(boom) }).save(access),
        ).rejects.toBe(boom);
    });
});

describe('PlatformAccessPrismaRepository.deleteByUserId', () => {
    it('remove o acesso do usuário, e não falha se não houver', async () => {
        const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
        await makeRepo({ deleteMany }).deleteByUserId('u1');
        expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    });
});

describe('PlatformAccessPrismaRepository.findByUserId', () => {
    it('devolve null quando não existe', async () => {
        const repo = makeRepo({ findUnique: vi.fn().mockResolvedValue(null) });
        await expect(repo.findByUserId('u1')).resolves.toBeNull();
    });

    it('reidrata a entidade', async () => {
        const repo = makeRepo({
            findUnique: vi.fn().mockResolvedValue({ userId: 'u1', role: 'INTERNAL_BILLING' }),
        });
        const result = await repo.findByUserId('u1');
        expect(result?.role).toBe('INTERNAL_BILLING');
    });
});
