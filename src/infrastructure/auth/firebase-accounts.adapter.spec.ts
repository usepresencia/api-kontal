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

const adapter = new FirebaseAccountsAdapter();

beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
});

describe('FirebaseAccountsAdapter', () => {
    it('lê as empresas da claim kontalMemberships', async () => {
        auth.getUserByEmail.mockResolvedValue({
            uid: 'u1',
            customClaims: {
                platformRole: 'INTERNAL_ADMIN',
                kontalMemberships: [{ companyId: A, role: 'OWNER' }],
            },
        });
        await expect(adapter.findByEmail('a@b.c')).resolves.toEqual({
            uid: 'u1',
            memberships: [{ companyId: A, role: 'OWNER' }],
            awaitsFirstPassword: false,
        });
    });

    it('conta sem claim volta com lista vazia', async () => {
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
        ['tem acesso ao Kontal', { customClaims: { kontalMemberships: [] } }],
        ['tem acesso a outro produto', { customClaims: { platformRole: 'INTERNAL_ADMIN' } }],
        ['está desativada', { disabled: true }],
    ])('conta que %s não aguarda a primeira senha', async (_, record) => {
        auth.getUserByEmail.mockResolvedValue({ uid: 'u1', providerData: [], ...record });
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

    it('grava a claim preservando as outras claims da conta', async () => {
        auth.getUser.mockResolvedValue({
            uid: 'u1',
            customClaims: { platformRole: 'INTERNAL_BILLING', activationCompleted: true },
        });
        await adapter.setMemberships('u1', [{ companyId: A, role: 'OWNER' }]);
        expect(auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
            platformRole: 'INTERNAL_BILLING',
            activationCompleted: true,
            kontalMemberships: [{ companyId: A, role: 'OWNER' }],
        });
    });
});
