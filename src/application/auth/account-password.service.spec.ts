import { AccountPasswordService } from './account-password.service.js';

const accounts = { hasPassword: vi.fn(), setPassword: vi.fn(), customToken: vi.fn() };
const toolkit = { signInWithCustomToken: vi.fn() };
const service = new AccountPasswordService(accounts as never, toolkit as never);

beforeEach(() => vi.resetAllMocks());

it('define a senha da conta que ainda não tem', async () => {
    accounts.hasPassword.mockResolvedValue(false);
    await service.set('fb-1', 'senha-segura');
    expect(accounts.setPassword).toHaveBeenCalledWith('fb-1', 'senha-segura');
});

it('devolve uma sessão nova, emitida depois da senha, porque trocar a senha revoga a anterior', async () => {
    const order: string[] = [];
    accounts.hasPassword.mockResolvedValue(false);
    accounts.setPassword.mockImplementation(async () => void order.push('senha'));
    accounts.customToken.mockImplementation(async () => {
        order.push('token');
        return 'custom';
    });
    toolkit.signInWithCustomToken.mockResolvedValue({ idToken: 'novo' });
    expect(await service.set('fb-1', 'senha-segura')).toEqual({ idToken: 'novo' });
    expect(accounts.customToken).toHaveBeenCalledWith('fb-1');
    expect(toolkit.signInWithCustomToken).toHaveBeenCalledWith('custom');
    expect(order).toEqual(['senha', 'token']);
});

it('não troca a senha de quem já tem uma', async () => {
    accounts.hasPassword.mockResolvedValue(true);
    await expect(service.set('fb-1', 'senha-segura')).rejects.toMatchObject({
        code: 'CONFLICT',
    });
    expect(accounts.setPassword).not.toHaveBeenCalled();
});
