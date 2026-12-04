import { FirebaseAccountsAdapter } from '@/infrastructure/auth/firebase-accounts.adapter.js';

const A = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';
const auth = {
    getUserByEmail: vi.fn(),
    createUser: vi.fn(),
    getUser: vi.fn(),
    setCustomUserClaims: vi.fn(),
    generatePasswordResetLink: vi.fn(),
};
vi.mock('@/infrastructure/auth/firebase.config.js', () => ({ firebaseAuth: () => auth }));

const members = { of: vi.fn(), replace: vi.fn() };
const adapter = new FirebaseAccountsAdapter(members as never);

beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
    members.of.mockReset().mockResolvedValue([]);
    members.replace.mockReset().mockResolvedValue(undefined);
});

describe('FirebaseAccountsAdapter', () => {
    it('lê as empresas dos membros do Firestore, não das claims da conta', async () => {
        members.of.mockResolvedValue([{ companyId: A, role: 'OWNER' }]);
        auth.getUserByEmail.mockResolvedValue({
            uid: 'u1',
            customClaims: { kontalMemberships: [{ companyId: 'outra', role: 'OWNER' }] },
        });
        await expect(adapter.findByEmail('a@b.c')).resolves.toEqual({
            uid: 'u1',
            memberships: [{ companyId: A, role: 'OWNER' }],
            awaitsFirstPassword: false,
        });
        expect(members.of).toHaveBeenCalledWith('u1');
    });

    it('conta sem vínculo volta com lista vazia', async () => {
        auth.getUserByEmail.mockResolvedValue({ uid: 'u1' });
        await expect(adapter.findByEmail('a@b.c')).resolves.toEqual({
            uid: 'u1',
            memberships: [],
            awaitsFirstPassword: true,
        });
    });

    it.each([
        ['tem senha', { providerData: [{ providerId: 'password' }] }],
        ['entra com o Google', { providerData: [{ providerId: 'google.com' }] }],
        ['tem acesso a outro produto', { customClaims: { platformRole: 'INTERNAL_ADMIN' } }],
        ['está desativada', { disabled: true }],
    ])('conta que %s não aguarda a primeira senha', async (_, record) => {
        auth.getUserByEmail.mockResolvedValue({ uid: 'u1', providerData: [], ...record });
        await expect(adapter.findByEmail('a@b.c')).resolves.toMatchObject({
            awaitsFirstPassword: false,
        });
    });

    it('conta com vínculo no Firestore não aguarda a primeira senha', async () => {
        members.of.mockResolvedValue([{ companyId: A, role: 'OWNER' }]);
        auth.getUserByEmail.mockResolvedValue({ uid: 'u1', providerData: [] });
        await expect(adapter.findByEmail('a@b.c')).resolves.toMatchObject({
            awaitsFirstPassword: false,
        });
    });

    it('devolve o código do link de redefinição de senha', async () => {
        auth.generatePasswordResetLink.mockResolvedValue(
            'https://x.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=abc-123&apiKey=k',
        );
        await expect(adapter.passwordCode('a@b.c')).resolves.toBe('abc-123');
        expect(auth.generatePasswordResetLink).toHaveBeenCalledWith('a@b.c');
    });

    it('link sem código é erro', async () => {
        auth.generatePasswordResetLink.mockResolvedValue(
            'https://x.firebaseapp.com/__/auth/action',
        );
        await expect(adapter.passwordCode('a@b.c')).rejects.toThrow('código');
    });

    it('conta inexistente volta null; outros erros sobem', async () => {
        auth.getUserByEmail.mockRejectedValueOnce({ code: 'auth/user-not-found' });
        await expect(adapter.findByEmail('a@b.c')).resolves.toBeNull();
        auth.getUserByEmail.mockRejectedValueOnce(new Error('rede'));
        await expect(adapter.findByEmail('a@b.c')).rejects.toThrow('rede');
    });

    it('cria a conta com o nome, quando informado', async () => {
        auth.createUser.mockResolvedValue({ uid: 'u2' });
        await adapter.create({ email: 'a@b.c', name: 'Ana' });
        expect(auth.createUser).toHaveBeenCalledWith({ email: 'a@b.c', displayName: 'Ana' });
        await adapter.create({ email: 'a@b.c' });
        expect(auth.createUser).toHaveBeenLastCalledWith({ email: 'a@b.c' });
    });

    it('grava os vínculos no Firestore, sem mexer nas claims da conta', async () => {
        await adapter.setMemberships('u1', [{ companyId: A, role: 'OWNER' }]);
        expect(members.replace).toHaveBeenCalledWith('u1', [{ companyId: A, role: 'OWNER' }]);
        expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
        expect(auth.getUser).not.toHaveBeenCalled();
    });

    it('cria a conta já com os vínculos lidos do Firestore', async () => {
        auth.createUser.mockResolvedValue({ uid: 'u3' });
        await expect(adapter.create({ email: 'a@b.c' })).resolves.toMatchObject({
            uid: 'u3',
            memberships: [],
            awaitsFirstPassword: true,
        });
        expect(members.of).toHaveBeenCalledWith('u3');
    });
});
