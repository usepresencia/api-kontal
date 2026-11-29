import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import type { IInvitationRepository } from '@/domain/invitations/invitation.repository.interface.js';
import type { InvitationLifecycleService } from './invitation-lifecycle.service.js';
import type { InvitationDeliveryService } from './invitation-delivery.service.js';
import { InvitationsService } from './invitations.service.js';
const repository = { findById: vi.fn(), listCompanyUsers: vi.fn(), listForEmail: vi.fn() };
const lifecycle = { create: vi.fn(), resend: vi.fn(), revoke: vi.fn(), accept: vi.fn() };
const delivery = { prepare: vi.fn() };
const accounts = { findByEmail: vi.fn(), setMemberships: vi.fn() };
const service = new InvitationsService(
    repository as unknown as IInvitationRepository,
    lifecycle as unknown as InvitationLifecycleService,
    delivery as unknown as InvitationDeliveryService,
    accounts as never,
);
const ctx: ResolvedTenantCtx = {
    companyId: 'c1',
    userId: 'u1',
    membershipRole: 'OWNER',
    platformRole: null,
};
beforeEach(() => {
    vi.resetAllMocks();
    lifecycle.create.mockResolvedValue({ id: 'i1' });
    lifecycle.resend.mockResolvedValue({ id: 'i1' });
    repository.findById.mockResolvedValue({
        id: 'i1',
        email: 'ana@example.com',
        deliveryChannels: ['EMAIL', 'WHATSAPP'],
        phone: '5511900000000',
    });
});
it('valida a configuração antes de criar e informa envio pendente, sem chamar o provedor na requisição', async () => {
    await expect(
        service.create(ctx, { email: 'ana@example.com', role: 'OPERATIONAL' }),
    ).resolves.toEqual({ id: 'i1', deliveryStatus: 'PENDING' });
    expect(delivery.prepare).toHaveBeenCalledWith('c1', 'ana@example.com', ['EMAIL'], null);
    delivery.prepare.mockRejectedValue(new Error('missing'));
    lifecycle.create.mockClear();
    await expect(
        service.create(ctx, { email: 'ana@example.com', role: 'OPERATIONAL' }),
    ).rejects.toThrow('missing');
    expect(lifecycle.create).not.toHaveBeenCalled();
});
it('mantém os canais persistidos ao reenviar e consulta somente o tenant autorizado', async () => {
    await expect(service.resend(ctx, 'i1')).resolves.toMatchObject({ deliveryStatus: 'PENDING' });
    expect(repository.findById).toHaveBeenCalledWith('c1', 'i1');
    expect(delivery.prepare).toHaveBeenCalledWith(
        'c1',
        'ana@example.com',
        ['EMAIL', 'WHATSAPP'],
        '5511900000000',
    );
});
it('rejeita IDs de outra empresa sem expor destinatário', async () => {
    repository.findById.mockResolvedValue(null);
    await expect(service.resend(ctx, 'foreign')).rejects.toMatchObject({
        code: 'INVITATION_UNAVAILABLE',
    });
    expect(delivery.prepare).not.toHaveBeenCalled();
});
it('exige proprietário para criar, reenviar e cancelar', async () => {
    const operational = { ...ctx, membershipRole: 'OPERATIONAL' as const };
    await expect(
        service.create(operational, { email: 'a@example.com', role: 'OWNER' }),
    ).rejects.toThrow();
    await expect(service.resend(operational, 'i1')).rejects.toThrow();
    expect(() => service.revoke(operational, 'i1')).toThrow();
    expect(delivery.prepare).not.toHaveBeenCalled();
});

describe('aceite', () => {
    const user = { userId: 'u9', firebaseUid: 'fb-9', email: 'ana@example.com' } as never;

    it('grava a empresa no acesso ao Kontal da conta, mantendo as outras', async () => {
        lifecycle.accept.mockResolvedValue({ companyId: 'c1', role: 'OPERATIONAL' });
        accounts.findByEmail.mockResolvedValue({
            uid: 'fb-9',
            memberships: [{ companyId: 'c0', role: 'OWNER' }],
        });
        await expect(service.accept('i1', user)).resolves.toEqual({ companyId: 'c1' });
        expect(accounts.setMemberships).toHaveBeenCalledWith('fb-9', [
            { companyId: 'c0', role: 'OWNER' },
            { companyId: 'c1', role: 'OPERATIONAL' },
        ]);
    });

    it('com o acesso cheio, o aceite segue e só não grava a empresa', async () => {
        lifecycle.accept.mockResolvedValue({ companyId: 'c9', role: 'OPERATIONAL' });
        accounts.findByEmail.mockResolvedValue({
            uid: 'fb-9',
            memberships: Array.from({ length: 8 }, (_, i) => ({
                companyId: `c${i}`,
                role: 'OWNER',
            })),
        });
        await expect(service.accept('i1', user)).resolves.toEqual({ companyId: 'c9' });
        expect(accounts.setMemberships).not.toHaveBeenCalled();
    });
});
