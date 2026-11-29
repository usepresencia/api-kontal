import type { InvitationTransaction } from '@/domain/invitations/invitation-unit-of-work.interface.js';
import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';
import type { SessionUser } from '@/domain/auth/session-user.js';
import { InvitationLifecycleService } from './invitation-lifecycle.service.js';
const now = new Date('2026-11-08T12:00:00Z');
const invite: InvitationRecord = {
    id: 'i1',
    companyId: 'c1',
    email: 'ana@example.com',
    name: 'Ana',
    role: 'ACCOUNTANT',
    status: 'PENDING',
    deliveryStatus: 'SENT',
    expiresAt: new Date(now.getTime() + 86400000),
    lastSentAt: new Date(now.getTime() - 120000),
    acceptedAt: null,
    invitedById: 'admin',
    company: { name: 'Empresa' },
};
const user: SessionUser = {
    userId: 'u1',
    firebaseUid: 'fb1',
    email: 'ana@example.com',
    authenticatedEmail: 'ana@example.com',
    emailVerified: true,
    name: 'Ana',
    avatarUrl: null,
    phone: null,
    isPlatformUser: false,
    memberships: [],
};
const tx = {
    company: vi.fn(),
    memberExists: vi.fn(),
    recipient: vi.fn(),
    invitation: vi.fn(),
    invitationByEmail: vi.fn(),
    invitationByTokenHash: vi.fn(),
    membership: vi.fn(),
    grant: vi.fn(),
    save: vi.fn(),
    notify: vi.fn(),
    sendCounts: vi.fn(),
    recordSend: vi.fn(),
    claimMemberPhone: vi.fn(),
    enqueueMemberConsent: vi.fn(),
};
const cipher = {
    encrypt: vi.fn((value: string, context: string) => `cifrado(${value}|${context})`),
};
const service = new InvitationLifecycleService(
    { transaction: run => run(tx as InvitationTransaction) },
    cipher as never,
);
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.resetAllMocks();
    tx.company.mockResolvedValue({ name: 'Empresa', isActive: true });
    tx.memberExists.mockResolvedValue(false);
    tx.recipient.mockResolvedValue(null);
    tx.invitation.mockResolvedValue(invite);
    tx.invitationByEmail.mockResolvedValue(null);
    tx.membership.mockResolvedValue(null);
    tx.sendCounts.mockResolvedValue({ company: 0, actor: 0 });
    tx.save.mockImplementation(value => Promise.resolve(value));
});
afterEach(() => vi.useRealTimers());
describe('InvitationLifecycleService', () => {
    it('normaliza a identidade e registra criação e tentativa na mesma unidade', async () => {
        const created = await service.create('c1', 'admin', {
            email: ' ANA@EXAMPLE.COM ',
            role: 'ACCOUNTANT',
        });
        expect(created.email).toBe('ana@example.com');
        expect(tx.recordSend).toHaveBeenCalledWith(created.id, 'c1', 'admin', now);
        expect(tx.save).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'PENDING', deliveryStatus: 'PENDING' }),
        );
    });
    it('o convite nasce com o token do link guardado cifrado e pelo hash', async () => {
        await service.create('c1', 'admin', { email: invite.email, role: 'ACCOUNTANT' });
        const saved = tx.save.mock.calls[0][0];
        expect(saved.claimTokenHash).toMatch(/^[a-f0-9]{64}$/);
        expect(saved.claimTokenCiphertext).toMatch(new RegExp(`\\|invitation:${saved.id}\\)$`));
    });
    it('reenviar troca o token: o link anterior deixa de valer', async () => {
        tx.invitation.mockResolvedValue({ ...invite, claimTokenHash: 'a'.repeat(64) });
        await service.resend('c1', 'i1', 'admin');
        const saved = tx.save.mock.calls[0][0];
        expect(saved.claimTokenHash).toMatch(/^[a-f0-9]{64}$/);
        expect(saved.claimTokenHash).not.toBe('a'.repeat(64));
    });
    it.each(['create', 'resend'] as const)(
        'bloqueia %s para destinatário de plataforma',
        async method => {
            tx.recipient.mockResolvedValue({ id: 'u1', isPlatformUser: true });
            const result =
                method === 'create'
                    ? service.create('c1', 'admin', { email: invite.email, role: 'ACCOUNTANT' })
                    : service.resend('c1', 'i1', 'admin');
            await expect(result).rejects.toMatchObject({ code: 'INVITATION_CONFLICT' });
            expect(tx.save).not.toHaveBeenCalled();
            expect(tx.recordSend).not.toHaveBeenCalled();
        },
    );
    it.each([
        { company: 20, actor: 0 },
        { company: 0, actor: 20 },
    ])('aplica limite de tentativas %j ao reenvio', async counts => {
        tx.sendCounts.mockResolvedValue(counts);
        await expect(service.resend('c1', 'i1', 'admin')).rejects.toMatchObject({
            code: 'INVITATION_COOLDOWN',
        });
        expect(tx.recordSend).not.toHaveBeenCalled();
    });
    it('mantém cooldown individual mesmo abaixo do limite global', async () => {
        tx.invitation.mockResolvedValue({ ...invite, lastSentAt: now });
        await expect(service.resend('c1', 'i1', 'admin')).rejects.toMatchObject({
            code: 'INVITATION_COOLDOWN',
        });
    });
    it('não permite criar duplicata de convite pendente', async () => {
        tx.invitationByEmail.mockResolvedValue(invite);
        await expect(
            service.create('c1', 'admin', { email: invite.email, role: 'OWNER' }),
        ).rejects.toMatchObject({ code: 'INVITATION_CONFLICT' });
    });
    it('não permite aceite por outra identidade', async () => {
        await expect(
            service.accept('i1', { ...user, authenticatedEmail: 'other@example.com' }),
        ).rejects.toThrow();
        expect(tx.grant).not.toHaveBeenCalled();
    });
    it('aceita e notifica sem sobrescrever cargo ativo', async () => {
        tx.membership.mockResolvedValue({ isActive: true, role: 'OWNER' });
        // O papel devolvido é o que continua valendo, não o do convite.
        await expect(service.accept('i1', user)).resolves.toEqual({
            companyId: 'c1',
            role: 'OWNER',
        });
        expect(tx.grant).not.toHaveBeenCalled();
        expect(tx.notify).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'admin', type: 'INVITATION_ACCEPTED' }),
        );
    });
    it('aceite repetido é idempotente', async () => {
        tx.invitation.mockResolvedValue({ ...invite, status: 'ACCEPTED' });
        tx.membership.mockResolvedValue({ isActive: true });
        await service.accept('i1', user);
        expect(tx.save).not.toHaveBeenCalled();
        expect(tx.notify).not.toHaveBeenCalled();
        expect(tx.enqueueMemberConsent).not.toHaveBeenCalled();
    });
    it('aceitar grava o WhatsApp do convite em quem não tem e pede o consentimento do membro', async () => {
        tx.invitation.mockResolvedValue({ ...invite, phone: '5511988887777' });
        await service.accept('i1', user);
        expect(tx.claimMemberPhone).toHaveBeenCalledWith('u1', '5511988887777');
        expect(tx.enqueueMemberConsent).toHaveBeenCalledWith('c1', 'u1');
    });
    it('convite antigo sem WhatsApp ainda pede o consentimento, que sai se o perfil tiver telefone', async () => {
        await service.accept('i1', user);
        expect(tx.claimMemberPhone).not.toHaveBeenCalled();
        expect(tx.enqueueMemberConsent).toHaveBeenCalledWith('c1', 'u1');
    });
    it('revoga somente convite pendente no tenant informado', async () => {
        await service.revoke('c1', 'i1');
        expect(tx.invitation).toHaveBeenCalledWith('i1', 'c1');
        expect(tx.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'REVOKED' }));
    });
});
