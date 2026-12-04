import { PlatformRole } from '@/domain/auth/platform-role.js';
import { PlatformAccessEntity } from '@/domain/entities/platform-access.entity.js';
import type { IPlatformAccessRepository } from '@/domain/repositories/platform-access.repository.interface.js';
import { PlatformRoleResolver } from '@/infrastructure/auth/platform-role.resolver.js';

const platformAccess = {
    findByUserId: vi.fn(),
    save: vi.fn(),
    deleteByUserId: vi.fn(),
} satisfies IPlatformAccessRepository;
const resolver = new PlatformRoleResolver(platformAccess);
const access = (role: PlatformRole) => PlatformAccessEntity.create({ userId: 'u1', role });

beforeEach(() => {
    platformAccess.findByUserId.mockReset().mockResolvedValue(null);
    platformAccess.save.mockReset().mockResolvedValue(undefined);
    platformAccess.deleteByUserId.mockReset().mockResolvedValue(undefined);
});

describe('PlatformRoleResolver', () => {
    it('sem acesso gravado e sem claim → null, sem gravar nada', async () => {
        await expect(resolver.resolve('u1', undefined)).resolves.toBeNull();
        expect(platformAccess.save).not.toHaveBeenCalled();
        expect(platformAccess.deleteByUserId).not.toHaveBeenCalled();
    });

    it('claim válida sem acesso gravado cria o PlatformAccess', async () => {
        await expect(resolver.resolve('u1', 'INTERNAL_ADMIN')).resolves.toBe('INTERNAL_ADMIN');
        expect(platformAccess.save).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'u1', role: 'INTERNAL_ADMIN' }),
        );
    });

    it('a claim vence o papel gravado e o troca', async () => {
        platformAccess.findByUserId.mockResolvedValue(access(PlatformRole.INTERNAL_BILLING));
        await expect(resolver.resolve('u1', 'INTERNAL_ADMIN')).resolves.toBe('INTERNAL_ADMIN');
        expect(platformAccess.save).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'u1', role: 'INTERNAL_ADMIN' }),
        );
    });

    it('claim igual ao papel gravado não regrava', async () => {
        platformAccess.findByUserId.mockResolvedValue(access(PlatformRole.INTERNAL_ADMIN));
        await expect(resolver.resolve('u1', 'INTERNAL_ADMIN')).resolves.toBe('INTERNAL_ADMIN');
        expect(platformAccess.save).not.toHaveBeenCalled();
    });

    it('sem claim, remove o acesso gravado: quem perdeu o papel na origem o perde aqui', async () => {
        platformAccess.findByUserId.mockResolvedValue(access(PlatformRole.INTERNAL_ADMIN));
        await expect(resolver.resolve('u1', undefined)).resolves.toBeNull();
        expect(platformAccess.deleteByUserId).toHaveBeenCalledWith('u1');
    });

    it.each([['SUPERUSER'], [42], [null], [{}]])(
        'claim inválida %j conta como sem claim',
        async claim => {
            platformAccess.findByUserId.mockResolvedValue(access(PlatformRole.INTERNAL_ADMIN));
            await expect(resolver.resolve('u1', claim)).resolves.toBeNull();
            expect(platformAccess.deleteByUserId).toHaveBeenCalledWith('u1');
            expect(platformAccess.save).not.toHaveBeenCalled();
        },
    );
});
