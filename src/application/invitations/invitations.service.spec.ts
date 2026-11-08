import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { ResolvedTenantCtx } from '@/domain/auth/tenant-context.js';
import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';
import type { InvitationLifecycleService } from './invitation-lifecycle.service.js';
import { InvitationsService } from './invitations.service.js';
const invitations = {
    create: vi.fn(),
    resend: vi.fn(),
    revoke: vi.fn(),
    accept: vi.fn(),
    listForEmail: vi.fn(),
    listCompanyUsers: vi.fn(),
    hasPending: vi.fn(),
    markDelivery: vi.fn(),
};
const mail = { assertReady: vi.fn(), send: vi.fn() };
const config = { get: () => 'https://app.kontal.test' } as unknown as ConfigService<Env, true>;
const service = new InvitationsService(
    invitations,
    mail,
    config,
    invitations as unknown as InvitationLifecycleService,
);
const ctx: ResolvedTenantCtx = {
    companyId: 'c1',
    userId: 'u1',
    membershipRole: 'OWNER',
    platformRole: null,
};
const invite = {
    id: 'i1',
    email: 'ana@example.com',
    name: 'Ana',
    lastSentAt: new Date(),
    company: { name: 'Empresa' },
} as InvitationRecord;
beforeEach(() => {
    vi.resetAllMocks();
    invitations.create.mockResolvedValue(invite);
    invitations.resend.mockResolvedValue(invite);
    mail.send.mockResolvedValue(undefined);
});
describe('InvitationsService', () => {
    it('impede envio sem configuração antes de persistir', async () => {
        mail.assertReady.mockImplementation(() => {
            throw new Error('Missing configuration');
        });
        await expect(
            service.create(ctx, { email: invite.email, role: 'OPERATIONAL' }),
        ).rejects.toThrow();
        expect(invitations.create).not.toHaveBeenCalled();
    });
    it('não permite que operacional crie, reenvie ou cancele convite', async () => {
        const operational = { ...ctx, membershipRole: 'OPERATIONAL' as const };
        await expect(
            service.create(operational, { email: invite.email, role: 'OWNER' }),
        ).rejects.toThrow();
        await expect(service.resend(operational, 'i1')).rejects.toThrow();
        expect(() => service.revoke(operational, 'i1')).toThrow();
        expect(mail.send).not.toHaveBeenCalled();
    });
    it('usa origem configurada sem carregar tokens no link e registra envio', async () => {
        await expect(
            service.create(ctx, { email: invite.email, role: 'OPERATIONAL' }),
        ).resolves.toEqual({ id: 'i1', deliveryStatus: 'SENT' });
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: invite.email,
                variables: {
                    name: 'Ana',
                    company_name: 'Empresa',
                    action_url: 'https://app.kontal.test/convites',
                    expires_in: '7 dias',
                },
            }),
        );
        expect(invitations.markDelivery).toHaveBeenCalledWith('i1', invite.lastSentAt, 'SENT');
    });
    it('registra falha sem apagar convite e permite novo envio', async () => {
        mail.send.mockRejectedValueOnce(new Error('Provider failed'));
        await expect(
            service.create(ctx, { email: invite.email, role: 'OPERATIONAL' }),
        ).resolves.toEqual({ id: 'i1', deliveryStatus: 'FAILED' });
        expect(invitations.markDelivery).toHaveBeenCalledWith('i1', invite.lastSentAt, 'FAILED');
        await expect(service.resend(ctx, 'i1')).resolves.toEqual({
            id: 'i1',
            deliveryStatus: 'SENT',
        });
    });
});
