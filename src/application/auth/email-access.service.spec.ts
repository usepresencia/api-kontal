import type { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import { EmailAccessService } from './email-access.service.js';

const repository = { create: vi.fn(), consume: vi.fn() };
const accounts = { findByEmail: vi.fn(), customToken: vi.fn() };
const toolkit = { configured: vi.fn(), signInWithCustomToken: vi.fn() };
const webUrl = 'https://kontal.web.presencia.com.br';
const service = new EmailAccessService(repository, accounts as never, toolkit, {
    get: () => webUrl,
} as unknown as ConfigService<Env, true>);
const token = 'a'.repeat(43);
const grant = {
    firebaseUid: 'firebase-user',
    email: 'ana@example.test',
    companyId: 'company',
    path: '/home',
};

beforeEach(() => {
    vi.resetAllMocks();
    toolkit.configured.mockReturnValue(true);
    repository.consume.mockResolvedValue(grant);
    accounts.findByEmail.mockResolvedValue({ uid: grant.firebaseUid });
    accounts.customToken.mockResolvedValue('custom-token');
    toolkit.signInWithCustomToken.mockResolvedValue({ idToken: 'id-token' });
});

it('emite links independentes, guarda só hashes e limita a validade a 24 horas', async () => {
    const before = Date.now();
    const first = await service.link('user', grant.email, 'company', '/home');
    const second = await service.link(
        'user',
        grant.email,
        'company',
        '/meu-perfil?secao=notificacoes&painel=preferencias',
    );
    expect(first).not.toBe(second);
    const url = new URL(first);
    expect(url.origin).toBe(webUrl);
    expect(url.pathname).toBe('/acesso-email');
    expect(url.search).toBe('');
    const secret = new URLSearchParams(url.hash.slice(1)).get('token')!;
    const saved = repository.create.mock.calls[0][0];
    expect(saved.tokenHash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(JSON.stringify(saved)).not.toContain(secret);
    expect(saved.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 86_400_000);
    expect(saved.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 86_400_000);
});

it.each(['https://evil.test', '//evil.test', '/admin', '/home?next=https://evil.test'])(
    'não emite credenciais para destino não autorizado: %s',
    async path => {
        await expect(service.link('user', grant.email, 'company', path)).rejects.toThrow();
        expect(repository.create).not.toHaveBeenCalled();
    },
);

it('consome o hash antes de abrir a sessão e devolve a empresa e o destino vinculados', async () => {
    expect(await service.session(token)).toEqual({
        idToken: 'id-token',
        companyId: 'company',
        path: '/home',
    });
    expect(repository.consume).toHaveBeenCalledWith(
        createHash('sha256').update(token).digest('hex'),
        expect.any(Date),
    );
    expect(accounts.customToken).toHaveBeenCalledWith('firebase-user');
});

it('recusa token malformado antes de acessar o banco', async () => {
    await expect(service.session('invalid')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(repository.consume).not.toHaveBeenCalled();
});

it('recusa links expirados, já consumidos ou cujo vínculo foi revogado', async () => {
    repository.consume.mockResolvedValue(null);
    await expect(service.session(token)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(accounts.customToken).not.toHaveBeenCalled();
});

it('não abre sessão em uma conta Firebase substituída com o mesmo e-mail', async () => {
    accounts.findByEmail.mockResolvedValue({ uid: 'different-user' });
    await expect(service.session(token)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(accounts.customToken).not.toHaveBeenCalled();
});

it('não envia links de acesso quando a troca de tokens não está configurada', async () => {
    toolkit.configured.mockReturnValue(false);
    await expect(service.link('user', grant.email, 'company', '/home')).rejects.toMatchObject({
        code: 'EMAIL_NOT_CONFIGURED',
    });
    expect(repository.create).not.toHaveBeenCalled();
});
