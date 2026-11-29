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
const accounts = { findByEmail: vi.fn(), create: vi.fn(), passwordCode: vi.fn() };
const account = (awaitsFirstPassword: boolean) => ({
    uid: 'fb-1',
    memberships: [],
    awaitsFirstPassword,
});
let service: InvitationClaimService;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.resetAllMocks();
    tx.invitationByTokenHash.mockImplementation(async (hash: string) =>
        hash === invite.claimTokenHash ? invite : null,
    );
    accounts.findByEmail.mockResolvedValue(null);
    accounts.create.mockResolvedValue(account(true));
    accounts.passwordCode.mockResolvedValue('codigo');
    service = new InvitationClaimService(
        { transaction: run => run(tx as never) },
        accounts as never,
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
    it('conta criada e nunca usada continua NEW', async () => {
        accounts.findByEmail.mockResolvedValue(account(true));
        expect((await service.preview(token)).account).toBe('NEW');
    });
    it('conta que já pode entrar ou já tem acesso é PASSWORD', async () => {
        accounts.findByEmail.mockResolvedValue(account(false));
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

describe('passwordCode', () => {
    it('cria a conta quando não existe e devolve o código do e-mail do convite', async () => {
        expect(await service.passwordCode(token)).toEqual({ code: 'codigo' });
        expect(accounts.create).toHaveBeenCalledWith({
            email: 'natanfkainak@gmail.com',
            name: 'Natan',
        });
        expect(accounts.passwordCode).toHaveBeenCalledWith('natanfkainak@gmail.com');
    });
    it('conta nunca usada recebe um código novo sem ser recriada', async () => {
        accounts.findByEmail.mockResolvedValue(account(true));
        await expect(service.passwordCode(token)).resolves.toEqual({ code: 'codigo' });
        expect(accounts.create).not.toHaveBeenCalled();
    });
    it('conta que já pode entrar ou já tem acesso nunca recebe código', async () => {
        accounts.findByEmail.mockResolvedValue(account(false));
        await expect(service.passwordCode(token)).rejects.toMatchObject({
            code: 'INVITATION_CONFLICT',
        });
        expect(accounts.passwordCode).not.toHaveBeenCalled();
    });
    it('dois cliques ao mesmo tempo: a segunda criação usa a conta recém-criada', async () => {
        accounts.findByEmail.mockResolvedValueOnce(null).mockResolvedValueOnce(account(true));
        accounts.create.mockRejectedValue(
            Object.assign(new Error('exists'), { code: 'auth/email-already-exists' }),
        );
        await expect(service.passwordCode(token)).resolves.toEqual({ code: 'codigo' });
    });
    it('falha do Firebase ao criar a conta sobe sem gerar código', async () => {
        accounts.create.mockRejectedValue(new Error('rede'));
        await expect(service.passwordCode(token)).rejects.toThrow('rede');
        expect(accounts.passwordCode).not.toHaveBeenCalled();
    });
    it('convite que não vale mais não cria conta', async () => {
        await expect(service.passwordCode('tok-antigo')).rejects.toMatchObject({
            code: 'INVITATION_UNAVAILABLE',
        });
        expect(accounts.create).not.toHaveBeenCalled();
    });
    it('a 11ª tentativa no mesmo link dentro de uma hora é barrada', async () => {
        for (let i = 0; i < 10; i++) await service.passwordCode(token);
        await expect(service.passwordCode(token)).rejects.toMatchObject({
            code: 'INVITATION_COOLDOWN',
        });
    });
    it('muitos convidados entrando pelo servidor do web não se barram entre si', async () => {
        tx.invitationByTokenHash.mockImplementation(async (hash: string) => ({
            ...invite,
            id: `convite-${hash}`,
        }));
        for (let i = 0; i < 40; i++)
            await expect(service.passwordCode(`tok-${i}`)).resolves.toEqual({ code: 'codigo' });
    });
});
