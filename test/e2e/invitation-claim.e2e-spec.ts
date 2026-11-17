import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';
import { emulatorTokenWithPassword } from '@test/e2e/support/firebase-emulator.js';

vi.hoisted(() => {
    process.env.KONTAL_WEB_URL = 'https://app.kontal.test';
});
vi.mock('@/infrastructure/notifications/mailtrap-email.transport.js', () => ({
    MailtrapEmailTransport: class {
        assertReady() {}
        send() {
            return Promise.resolve();
        }
    },
}));
const { api, db, resolve } = useTestApp();
const C = '11111111-1111-4111-8111-111111111111';

beforeEach(async () => {
    await createCompanyFixture(db(), { id: C });
});

/** Cria o convite e devolve o token do link, como a entrega o monta. */
async function invitationToken(email: string) {
    return (await invitation(email)).token;
}
async function invitation(email: string) {
    const created = await api()
        .post('/api/v1/company/invitations')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .send({ email, name: 'Pessoa Convidada', role: 'OPERATIONAL', phone: '(11) 98888-7777' })
        .expect(201);
    const row = await db().companyInvitation.findUniqueOrThrow({
        where: { id: created.body.id },
    });
    const token = resolve<ICredentialCipher>(CREDENTIAL_CIPHER).decrypt(
        row.claimTokenCiphertext!,
        `invitation:${row.id}`,
    );
    return { id: row.id, token };
}

it('o convidado novo entra pelo link, define a senha, aceita e depois só entra pelo login', async () => {
    const { id, token } = await invitation('convidado.novo@presencia.test');

    const preview = await api().get(`/api/v1/public/invitations/${token}`).expect(200);
    expect(preview.body).toMatchObject({ account: 'NEW', invitedEmail: 'co***@presencia.test' });

    const session = await api().post(`/api/v1/public/invitations/${token}/session`).expect(200);
    const auth = { Authorization: `Bearer ${session.body.idToken}` };
    const me = await api().get('/api/v1/auth/me').set(auth).expect(200);
    expect(me.body.email).toBe('convidado.novo@presencia.test');

    await api().post('/api/v1/auth/password').set(auth).send({ password: 'curta' }).expect(400);
    // O Firebase registra a revogação por segundo; evita depender de salvar a senha
    // no mesmo segundo em que a sessão do convite foi emitida.
    await new Promise(resolve => setTimeout(resolve, 1100));
    // Trocar a senha revoga a sessão do link: a resposta traz a sessão nova.
    const renewed = await api()
        .post('/api/v1/auth/password')
        .set(auth)
        .send({ password: 'senha-segura' })
        .expect(200);
    expect(renewed.body.idToken).toEqual(expect.any(String));
    await api().get('/api/v1/auth/me').set(auth).expect(401);
    auth.Authorization = `Bearer ${renewed.body.idToken}`;
    await api().get('/api/v1/auth/me').set(auth).expect(200);
    expect(
        await emulatorTokenWithPassword('convidado.novo@presencia.test', 'senha-segura'),
    ).toEqual(expect.any(String));
    await api()
        .post('/api/v1/auth/password')
        .set(auth)
        .send({ password: 'outra-senha' })
        .expect(409);

    expect((await api().get(`/api/v1/public/invitations/${token}`)).body.account).toBe('PASSWORD');
    await api().post(`/api/v1/public/invitations/${token}/session`).expect(409);
    const accepted = await api().post(`/api/v1/invitations/${id}/accept`).set(auth).expect(200);
    expect(accepted.body).toEqual({ companyId: C });
    // O aceite grava o WhatsApp do convite no novo membro e agenda o pedido de consentimento.
    const member = await db().user.findFirstOrThrow({
        where: { email: 'convidado.novo@presencia.test' },
    });
    expect(member.phone).toBe('5511988887777');
    expect(
        await db().notificationDelivery.count({
            where: { companyId: C, userId: member.id, type: 'CONSENT_REQUEST' },
        }),
    ).toBe(1);
    await api().get(`/api/v1/public/invitations/${token}`).expect(410);
});

it('o link de antes do reenvio deixa de valer', async () => {
    const first = await invitationToken('reenvio@presencia.test');
    const row = await db().companyInvitation.findFirstOrThrow({
        where: { email: 'reenvio@presencia.test' },
    });
    await db().companyInvitation.update({
        where: { id: row.id },
        data: { lastSentAt: new Date(Date.now() - 61_000) },
    });
    await api()
        .post(`/api/v1/company/invitations/${row.id}/resend`)
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .expect(200);
    await api().get(`/api/v1/public/invitations/${first}`).expect(410);
});
