import { useTestApp } from '@test/e2e/support/app.js';
import { emulatorFirebaseIdToken } from '@test/e2e/support/firebase-emulator.js';
import { testIssuer } from '@test/e2e/support/test-issuer.js';

const { api, db } = useTestApp();
const claims = {
    sub: 'sub-1',
    firebase_uid: 'uid-token',
    firebase_project: process.env.FIREBASE_PROJECT_ID,
    email: 'token@presencia.test',
    email_verified: true,
    platformRole: 'INTERNAL_ADMIN',
};
const me = (token: string) => api().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

describe('autenticação pelo access token do auth', () => {
    it('aceita o token do auth e cria o usuário pelo UID', async () => {
        const response = await me(testIssuer.sign(claims)).expect(200);
        expect(response.body).toMatchObject({
            firebaseUid: 'uid-token',
            email: 'token@presencia.test',
            platformRole: 'INTERNAL_ADMIN',
        });
    });

    it('recusa o ID token do Firebase', async () => {
        await me(await emulatorFirebaseIdToken('admin')).expect(401);
        expect(await db().user.count()).toBe(0);
    });

    it.each([
        ['de outra API', 401, { aud: 'api-presencia' }, {}],
        ['expirado', 401, { exp: Math.floor(Date.now() / 1000) - 60 }, {}],
        ['de outro projeto', 401, { firebase_project: 'outro-projeto' }, {}],
        ['do tipo ID token', 401, {}, { typ: 'JWT' }],
        ['sem e-mail', 401, { email: undefined }, {}],
        ['sem o escopo api', 403, { scope: 'openid' }, {}],
    ])('recusa um token %s sem criar usuário', async (_, status, extra, header) => {
        await me(testIssuer.sign({ ...claims, ...extra }, header)).expect(status);
        expect(await db().user.count()).toBe(0);
    });
});
