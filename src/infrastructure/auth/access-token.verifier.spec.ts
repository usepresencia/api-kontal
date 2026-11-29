import {
    ForbiddenException,
    Logger,
    ServiceUnavailableException,
    UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { AccessTokenVerifier } from '@/infrastructure/auth/access-token.verifier.js';
import { startTestIssuer } from '@test/support/auth-issuer.js';

let issuer: Awaited<ReturnType<typeof startTestIssuer>>;
const verifierFor = (url: string) =>
    new AccessTokenVerifier({
        get: (key: string) => (key === 'AUTH_ISSUER' ? url : 'api-presencia'),
    } as unknown as ConfigService<Env, true>);
const claims = { sub: 's1', firebase_uid: 'fb1', firebase_project: 'api-presencia' };
const verify = (extra: Record<string, unknown> = {}, header?: Record<string, unknown>) =>
    verifierFor(issuer.url).verify(issuer.sign({ ...claims, ...extra }, header));

beforeAll(async () => {
    issuer = await startTestIssuer();
});
afterAll(() => issuer.close());
beforeEach(() => vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('AccessTokenVerifier', () => {
    it('devolve a pessoa do access token, com as claims do Kontal', async () => {
        await expect(
            verify({ email: 'a@kontal.com', platformRole: 'INTERNAL_ADMIN' }),
        ).resolves.toMatchObject({
            firebaseUid: 'fb1',
            email: 'a@kontal.com',
            claims: { platformRole: 'INTERNAL_ADMIN' },
        });
    });

    it.each([
        ['de outra API', { aud: 'api-presencia' }, undefined],
        ['expirado', { exp: Math.floor(Date.now() / 1000) - 60 }, undefined],
        ['de outro emissor', { iss: 'https://outro.example.test' }, undefined],
        ['de outro projeto Firebase', { firebase_project: 'outro-projeto' }, undefined],
        ['sem o UID do Firebase', { firebase_uid: undefined }, undefined],
        ['do tipo ID token', {}, { typ: 'JWT' }],
    ])('401 para um token %s', async (_, extra, header) => {
        await expect(verify(extra, header)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('401 para um valor que não é um token', async () => {
        await expect(verifierFor(issuer.url).verify('abc')).rejects.toBeInstanceOf(
            UnauthorizedException,
        );
    });

    it('403 para um token sem o escopo api', async () => {
        await expect(verify({ scope: 'outro' })).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('503 quando as chaves do auth não podem ser obtidas', async () => {
        await expect(
            verifierFor('http://127.0.0.1:1').verify(
                issuer.sign({ ...claims, iss: 'http://127.0.0.1:1' }),
            ),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('não escreve o token no log', async () => {
        const token = issuer.sign({ ...claims, aud: 'api-presencia' });
        await expect(verifierFor(issuer.url).verify(token)).rejects.toThrow();
        expect(JSON.stringify(vi.mocked(Logger.prototype.warn).mock.calls)).not.toContain(token);
    });

    it('não sobe com um emissor sem HTTPS', () => {
        expect(() => verifierFor('http://auth.web.presencia.com.br')).toThrow('issuer');
    });
});
