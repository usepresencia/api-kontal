import type { InvitationRecord } from '@/domain/invitations/invitation.repository.interface.js';
import { hashInvitationToken } from '@/domain/invitations/invitation-token.js';
import { InvitationClaimService } from './invitation-claim.service.js';

const now = new Date('2026-11-17T12:00:00Z');
const token = 'tok-valido';
const invite: InvitationRecord = {
    id: 'i1',
    companyId: 'c1',
    email: 'natanfkainak@gmail.com',
    name: 'Natan',
    role: 'OPERATIONAL',
    status: 'PENDING',
    deliveryStatus: 'SENT',
    expiresAt: new Date('2026-11-20T00:00:00Z'),
    lastSentAt: now,
    invitedById: 'u1',
    acceptedAt: null,
    company: { name: 'Presencia Ltda' },
    claimTokenHash: hashInvitationToken(token),
};
const tx = { invitationByTokenHash: vi.fn() };
const accounts = {
    findByEmail: vi.fn(),
    create: vi.fn(),
    hasPassword: vi.fn(),
    customToken: vi.fn(),
    verifyEmail: vi.fn(),
};
const toolkit = { configured: vi.fn(), signInWithCustomToken: vi.fn() };
let service: InvitationClaimService;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.resetAllMocks();
    tx.invitationByTokenHash.mockImplementation(async (hash: string) =>
        hash === invite.claimTokenHash ? invite : null,
    );
    accounts.findByEmail.mockResolvedValue(null);
    accounts.create.mockResolvedValue({ uid: 'fb-1', memberships: [] });
    accounts.customToken.mockResolvedValue('custom');
    toolkit.configured.mockReturnValue(true);
    toolkit.signInWithCustomToken.mockResolvedValue({ idToken: 'id-token' });
    service = new InvitationClaimService(
        { transaction: run => run(tx as never) },
        accounts as never,
        toolkit as never,
    );
});
afterEach(() => vi.useRealTimers());

describe('preview', () => {
    it('mostra empresa, papel e o e-mail mascarado; conta inexistente é NEW', async () => {
        expect(await service.preview(token)).toEqual({
            id: 'i1',
            companyName: 'Presencia Ltda',
            invitedEmail: 'na***@gmail.com',
            role: 'OPERATIONAL',
            account: 'NEW',
        });
    });
    it('conta com senha é PASSWORD', async () => {
        accounts.findByEmail.mockResolvedValue({ uid: 'fb-1', memberships: [] });
        accounts.hasPassword.mockResolvedValue(true);
        expect((await service.preview(token)).account).toBe('PASSWORD');
    });
    it.each([
        ['token de um reenvio anterior', 'tok-antigo', {}],
        ['convite vencido', token, { expiresAt: new Date('2026-11-17T11:00:00Z') }],
        ['convite aceito', token, { status: 'ACCEPTED' }],
        ['convite revogado', token, { status: 'REVOKED' }],
    ])('%s não vale', async (_, value, patch) => {
        tx.invitationByTokenHash.mockResolvedValue({ ...invite, ...patch });
        if (value !== token) tx.invitationByTokenHash.mockResolvedValue(null);
        await expect(service.preview(value)).rejects.toMatchObject({
            code: 'INVITATION_UNAVAILABLE',
        });
    });
});

describe('conta que já existe', () => {
    it('mesmo sem senha, entra pelo login e nunca abre sessão pelo link', async () => {
        accounts.findByEmail.mockResolvedValue({ uid: 'fb-existente', memberships: [] });
        accounts.hasPassword.mockResolvedValue(false);
        expect((await service.preview(token)).account).toBe('PASSWORD');
        await expect(service.session(token)).rejects.toMatchObject({
            code: 'INVITATION_CONFLICT',
        });
        expect(accounts.verifyEmail).not.toHaveBeenCalled();
        expect(accounts.customToken).not.toHaveBeenCalled();
    });
});

describe('session', () => {
    it('cria a conta quando não existe e devolve o ID token', async () => {
        expect(await service.session(token)).toEqual({ idToken: 'id-token' });
        expect(accounts.create).toHaveBeenCalledWith({
            email: 'natanfkainak@gmail.com',
            name: 'Natan',
        });
        expect(toolkit.signInWithCustomToken).toHaveBeenCalledWith('custom');
    });
    it('marca o e-mail do convite como verificado antes de abrir a sessão, para o aceite valer', async () => {
        const order: string[] = [];
        accounts.verifyEmail.mockImplementation(async () => void order.push('verify'));
        accounts.customToken.mockImplementation(async () => {
            order.push('token');
            return 'custom';
        });
        await service.session(token);
        expect(accounts.verifyEmail).toHaveBeenCalledWith('fb-1');
        expect(order).toEqual(['verify', 'token']);
    });
    it('dois cliques ao mesmo tempo: a segunda criação vira conflito, não erro 500', async () => {
        accounts.create.mockRejectedValue(
            Object.assign(new Error('exists'), { code: 'auth/email-already-exists' }),
        );
        await expect(service.session(token)).rejects.toMatchObject({
            code: 'INVITATION_CONFLICT',
        });
    });
    it('conta com senha não abre sessão pelo link', async () => {
        accounts.findByEmail.mockResolvedValue({ uid: 'fb-1', memberships: [] });
        accounts.hasPassword.mockResolvedValue(true);
        await expect(service.session(token)).rejects.toMatchObject({
            code: 'INVITATION_CONFLICT',
        });
        expect(accounts.customToken).not.toHaveBeenCalled();
    });
    it('sem a chave web do Firebase, o link fica desligado', async () => {
        toolkit.configured.mockReturnValue(false);
        await expect(service.session(token)).rejects.toMatchObject({
            code: 'INVITATION_LINK_DISABLED',
        });
        expect(accounts.create).not.toHaveBeenCalled();
    });
    it('a 11ª tentativa no mesmo link dentro de uma hora é barrada', async () => {
        for (let i = 0; i < 10; i++) await service.session(token);
        await expect(service.session(token)).rejects.toMatchObject({
            code: 'INVITATION_COOLDOWN',
        });
    });
    it('muitos convidados entrando pelo servidor do web não se barram entre si', async () => {
        tx.invitationByTokenHash.mockImplementation(async (hash: string) => ({
            ...invite,
            id: `convite-${hash}`,
        }));
        for (let i = 0; i < 40; i++)
            await expect(service.session(`tok-${i}`)).resolves.toEqual({ idToken: 'id-token' });
    });
});
