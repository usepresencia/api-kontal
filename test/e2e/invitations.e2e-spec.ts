import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';
import { emulatorTokenForUid } from '@test/e2e/support/firebase-emulator.js';
import { firebaseAuth } from '@/infrastructure/auth/firebase.config.js';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.hoisted(() => {
    process.env.KONTAL_WEB_URL = 'https://app.kontal.test';
});
vi.mock('@/infrastructure/notifications/mailtrap-email.transport.js', () => ({
    MailtrapEmailTransport: class {
        assertReady() {}
        send() {
            return sendMail();
        }
    },
}));
const { api, db, resolve } = useTestApp();
const C = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';
const email = 'cliente@presencia.test';
beforeEach(async () => {
    sendMail.mockReset().mockResolvedValue(undefined);
    await createCompanyFixture(db(), { id: C });
    await createCompanyFixture(db(), { id: D });
});
async function deliverQueued() {
    const rows = await db().notificationDelivery.findMany({
        where: { status: { in: ['PENDING', 'RETRYING'] } },
    });
    for (const row of rows)
        await resolve(MessageDeliveryService)
            .deliver(row.id)
            .catch(() => undefined);
}
async function invite(target = email, role = 'OPERATIONAL') {
    const result = await api()
        .post('/api/v1/company/invitations')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .send({ email: target, name: 'Pessoa convidada', role, phone: '(11) 98888-7777' });
    await deliverQueued();
    return result;
}
async function verifiedCustomer() {
    await bearer('customer');
    await firebaseAuth().updateUser('uid-customer', { emailVerified: true });
    return { Authorization: `Bearer ${await emulatorTokenForUid('uid-customer')}` };
}
async function ageInvitation(id: string) {
    await db().companyInvitation.update({
        where: { id },
        data: { lastSentAt: new Date(Date.now() - 61_000) },
    });
}
describe('convites e notificações', () => {
    it('exige autenticação', async () => {
        await api().get('/api/v1/company/users').set('X-Tenant-Id', C).expect(401);
        await api().get('/api/v1/invitations').expect(401);
    });
    it('cria sem conceder acesso e normaliza o e-mail', async () => {
        const response = await invite('CLIENTE@presencia.test');
        expect(response.status).toBe(201);
        expect(response.body.deliveryStatus).toBe('PENDING');
        expect(await db().membership.count({ where: { companyId: C } })).toBe(0);
        expect(
            (await db().companyInvitation.findUnique({ where: { id: response.body.id } }))?.email,
        ).toBe(email);
        expect(sendMail).toHaveBeenCalledOnce();
    });
    it.each(['OPERATIONAL', 'ACCOUNTANT', 'SUPPORT'])('não permite que %s convide', async role => {
        const auth = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: C, role }],
        });
        await api()
            .post('/api/v1/company/invitations')
            .set(auth)
            .set('X-Tenant-Id', C)
            .send({ email, role: 'OWNER', phone: '(11) 98888-7777' })
            .expect(403);
        expect(sendMail).not.toHaveBeenCalled();
    });
    it('permite OWNER da empresa convidar e consultar a lista real', async () => {
        const owner = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: C, role: 'OWNER' }],
        });
        await api()
            .post('/api/v1/company/invitations')
            .set(owner)
            .set('X-Tenant-Id', C)
            .send({ email, role: 'ACCOUNTANT', phone: '(11) 98888-7777' })
            .expect(201);
        const list = await api()
            .get('/api/v1/company/users')
            .set(owner)
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(list.body.items).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ email, status: 'PENDING', role: 'ACCOUNTANT' }),
                expect.objectContaining({ email: 'membro@presencia.test', status: 'ACTIVE' }),
            ]),
        );
    });
    it('não duplica convite pendente', async () => {
        await invite();
        expect((await invite()).status).toBe(409);
        expect(await db().companyInvitation.count()).toBe(1);
    });
    it('não convida membro ativo', async () => {
        await api()
            .get('/api/v1/auth/me')
            .set(
                await bearerWithClaims('member', {
                    kontalMemberships: [{ companyId: C, role: 'OWNER' }],
                }),
            )
            .expect(200);
        expect((await invite('membro@presencia.test')).status).toBe(409);
    });
    it('limita o onboarding e não libera dados da empresa antes do aceite', async () => {
        await invite();
        const auth = await bearer('customer');
        await api().post('/api/v1/auth/session').set(auth).expect(200);
        await api().get('/api/v1/auth/me').set(auth).expect(200);
        await api().get('/api/v1/auth/tenants').set(auth).expect(200, []);
        const mine = await api().get('/api/v1/invitations').set(auth).expect(200);
        expect(mine.body).toHaveLength(1);
        await api().get('/api/v1/company/users').set(auth).set('X-Tenant-Id', C).expect(403);
    });
    it('rejeita aceite de e-mail não verificado', async () => {
        const { body } = await invite();
        await api()
            .post(`/api/v1/invitations/${body.id}/accept`)
            .set(await bearer('customer'))
            .expect(403);
        expect(await db().membership.count()).toBe(0);
    });
    it('rejeita e-mail de outra pessoa sem conceder acesso', async () => {
        const { body } = await invite();
        await invite('membro@presencia.test');
        await bearer('member');
        await firebaseAuth().updateUser('uid-member', { emailVerified: true });
        await api()
            .post(`/api/v1/invitations/${body.id}/accept`)
            .set('Authorization', `Bearer ${await emulatorTokenForUid('uid-member')}`)
            .expect(403);
        expect(await db().membership.count()).toBe(0);
    });
    it('aceita atomicamente, persiste no próximo token sem claim e notifica remetente', async () => {
        const { body } = await invite();
        const auth = await verifiedCustomer();
        await api()
            .post(`/api/v1/invitations/${body.id}/accept`)
            .set(auth)
            .expect(200, { companyId: C });
        await api().get('/api/v1/company').set(auth).set('X-Tenant-Id', C).expect(200);
        const membership = await db().membership.findFirst({ where: { companyId: C } });
        expect(membership).toMatchObject({
            role: 'OPERATIONAL',
            source: 'INVITATION',
            isActive: true,
        });
        await api().post(`/api/v1/invitations/${body.id}/accept`).set(auth).expect(200);
        expect(await db().membership.count()).toBe(1);
        const notifications = await api()
            .get('/api/v1/notifications')
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(notifications.body.items).toHaveLength(1);
        expect(notifications.body.items[0].title).toBe('Convite aceito');
    });
    it('registra falha de envio e permite reenvio após cooldown', async () => {
        sendMail.mockRejectedValueOnce(new Error('Mailtrap unavailable'));
        const { body } = await invite();
        expect(body.deliveryStatus).toBe('PENDING');
        await api()
            .post(`/api/v1/company/invitations/${body.id}/resend`)
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(429);
        await ageInvitation(body.id as string);
        const resend = await api()
            .post(`/api/v1/company/invitations/${body.id}/resend`)
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(resend.body.deliveryStatus).toBe('PENDING');
        await deliverQueued();
        expect(
            (await db().companyInvitation.findUnique({ where: { id: body.id } }))?.deliveryStatus,
        ).toBe('SENT');
    });
    it('rejeita empresa diferente no cancelamento e reenvio', async () => {
        const { body } = await invite();
        const admin = await bearer('admin');
        await api()
            .delete(`/api/v1/company/invitations/${body.id}`)
            .set(admin)
            .set('X-Tenant-Id', D)
            .expect(410);
        await api()
            .post(`/api/v1/company/invitations/${body.id}/resend`)
            .set(admin)
            .set('X-Tenant-Id', D)
            .expect(410);
    });
    it('cancelamento invalida o aceite', async () => {
        const { body } = await invite();
        const auth = await verifiedCustomer();
        await api()
            .delete(`/api/v1/company/invitations/${body.id}`)
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(204);
        await api().post(`/api/v1/invitations/${body.id}/accept`).set(auth).expect(403);
        expect(await db().membership.count()).toBe(0);
    });
    it('não apresenta convites expirados nem libera onboarding por eles', async () => {
        const { body } = await invite();
        await db().companyInvitation.update({
            where: { id: body.id },
            data: { expiresAt: new Date(Date.now() - 1_000) },
        });
        await api()
            .post('/api/v1/auth/session')
            .set(await bearer('customer'))
            .expect(403);
        const users = await api()
            .get('/api/v1/company/users')
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(users.body.items[0].status).toBe('EXPIRED');
    });
    it('não permite que terceiros leiam ou marquem notificações', async () => {
        const { body } = await invite();
        await api()
            .post(`/api/v1/invitations/${body.id}/accept`)
            .set(await verifiedCustomer())
            .expect(200);
        const notification = (await db().notification.findFirst({
            where: { title: 'Convite aceito' },
        }))!;
        const auth = await bearer('customer');
        await api()
            .patch(`/api/v1/notifications/${notification.id}/read`)
            .set(auth)
            .set('X-Tenant-Id', C)
            .expect(204);
        expect(
            (await db().notification.findUnique({ where: { id: notification.id } }))?.readAt,
        ).toBeNull();
        await api()
            .patch(`/api/v1/notifications/${notification.id}/read`)
            .set(await bearer('admin'))
            .set('X-Tenant-Id', D)
            .expect(204);
        expect(
            (await db().notification.findUnique({ where: { id: notification.id } }))?.readAt,
        ).toBeNull();
        await api()
            .patch(`/api/v1/notifications/${notification.id}/read`)
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .expect(204);
        expect(
            (await db().notification.findUnique({ where: { id: notification.id } }))?.readAt,
        ).not.toBeNull();
    });
    it('aceites concorrentes não duplicam vínculos ou notificações', async () => {
        const { body } = await invite();
        const auth = await verifiedCustomer();
        const responses = await Promise.all([
            api().post(`/api/v1/invitations/${body.id}/accept`).set(auth),
            api().post(`/api/v1/invitations/${body.id}/accept`).set(auth),
        ]);
        expect(
            responses.map(res => res.status),
            JSON.stringify(responses.map(res => res.body)),
        ).toEqual([200, 200]);
        expect(await db().membership.count()).toBe(1);
        expect(await db().notification.count({ where: { title: 'Convite aceito' } })).toBe(1);
    });
    it('empresa inativa não permite aceite ou onboarding', async () => {
        const { body } = await invite();
        const auth = await verifiedCustomer();
        await db().company.update({ where: { id: C }, data: { isActive: false } });
        await api().post(`/api/v1/invitations/${body.id}/accept`).set(auth).expect(403);
        expect(await db().membership.count()).toBe(0);
    });
    it('não aceita campos extras para trocar empresa ou remetente', async () => {
        await api()
            .post('/api/v1/company/invitations')
            .set(await bearer('admin'))
            .set('X-Tenant-Id', C)
            .send({ email, role: 'OWNER', companyId: D, invitedById: 'outro' })
            .expect(400);
        expect(await db().companyInvitation.count()).toBe(0);
        expect(sendMail).not.toHaveBeenCalled();
    });
    it('aceite e cancelamento concorrentes mantêm o estado consistente', async () => {
        const { body } = await invite();
        const auth = await verifiedCustomer();
        const admin = await bearer('admin');
        const [accepted, revoked] = await Promise.all([
            api().post(`/api/v1/invitations/${body.id}/accept`).set(auth),
            api().delete(`/api/v1/company/invitations/${body.id}`).set(admin).set('X-Tenant-Id', C),
        ]);
        const row = await db().companyInvitation.findUniqueOrThrow({ where: { id: body.id } });
        if (row.status === 'ACCEPTED') {
            expect(accepted.status).toBe(200);
            expect(revoked.status).toBe(410);
            expect(await db().membership.count()).toBe(1);
        } else {
            expect(row.status).toBe('REVOKED');
            expect([403, 410]).toContain(accepted.status);
            expect(revoked.status).toBe(204);
            expect(await db().membership.count()).toBe(0);
        }
    });
});

it('pagina todos os usuários e pesquisa no servidor sem interpretar curingas', async () => {
    const auth = await bearer('admin');
    await api().get('/api/v1/auth/me').set(auth).expect(200);
    const actor = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
    await db().companyInvitation.createMany({
        data: Array.from({ length: 205 }, (_, i) => ({
            companyId: C,
            invitedById: actor.id,
            email: `pessoa${String(i).padStart(3, '0')}@example.com`,
            name: `Pessoa ${String(i).padStart(3, '0')}`,
            role: 'OPERATIONAL' as const,
            expiresAt: new Date(Date.now() + 86400000),
            lastSentAt: new Date(),
        })),
    });
    const last = await api()
        .get('/api/v1/company/users?page=21&pageSize=10')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(last.body).toMatchObject({ total: 205, page: 21, pageSize: 10 });
    expect(last.body.items).toHaveLength(5);
    const found = await api()
        .get('/api/v1/company/users?search=pessoa204')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(found.body.total).toBe(1);
    const escaped = await api()
        .get('/api/v1/company/users?search=%25')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(escaped.body.total).toBe(0);
});
it('bloqueia reenvio quando a empresa já tem 20 tentativas recentes', async () => {
    const { body } = await invite();
    await ageInvitation(body.id as string);
    const actor = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
    await db().invitationSendAttempt.createMany({
        data: Array.from({ length: 19 }, () => ({
            invitationId: body.id,
            companyId: C,
            actorId: actor.id,
        })),
    });
    await api()
        .post(`/api/v1/company/invitations/${body.id}/resend`)
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .expect(429);
    expect(sendMail).toHaveBeenCalledTimes(1);
});
it('recusa criação para acesso gerenciado pela plataforma', async () => {
    await api()
        .get('/api/v1/auth/me')
        .set(await bearer('billing'))
        .expect(200);
    const recipient = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-billing' } });
    await invite(recipient.email);
    expect((await invite(recipient.email)).status).toBe(409);
    expect(sendMail).not.toHaveBeenCalled();
});
it('nega leitura e escrita na empresa inativa mesmo tendo outra empresa ativa', async () => {
    const auth = await bearerWithClaims('member', {
        kontalMemberships: [
            { companyId: C, role: 'OWNER' },
            { companyId: D, role: 'OWNER' },
        ],
    });
    await api().get('/api/v1/company').set(auth).set('X-Tenant-Id', C).expect(200);
    await db().company.update({ where: { id: C }, data: { isActive: false } });
    await api().get('/api/v1/company').set(auth).set('X-Tenant-Id', C).expect(403);
    await api()
        .post('/api/v1/company/invitations')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ email, role: 'OPERATIONAL', phone: '(11) 98888-7777' })
        .expect(403);
    await api().get('/api/v1/company').set(auth).set('X-Tenant-Id', D).expect(200);
});

it('sincroniza e-mail verificado sem perder dados pessoais nem duplicar vínculo', async () => {
    const { body } = await invite();
    const original = await verifiedCustomer();
    await api().post(`/api/v1/invitations/${body.id}/accept`).set(original).expect(200);
    await db().user.update({
        where: { firebaseUid: 'uid-customer' },
        data: { name: 'Nome editado', phone: '11988887777' },
    });
    await firebaseAuth().updateUser('uid-customer', {
        email: 'novo-cliente@example.test',
        emailVerified: true,
    });
    const auth = { Authorization: `Bearer ${await emulatorTokenForUid('uid-customer')}` };
    const me = await api().get('/api/v1/auth/me').set(auth).expect(200);
    expect(me.body).toMatchObject({
        email: 'novo-cliente@example.test',
        name: 'Nome editado',
        phone: '11988887777',
    });
    expect((await invite('novo-cliente@example.test')).status).toBe(409);
    expect(await db().membership.count()).toBe(1);
});
it('reenvios concorrentes não ultrapassam o teto de tentativas', async () => {
    const first = await invite();
    const second = await invite('outra@example.test');
    await ageInvitation(first.body.id as string);
    await ageInvitation(second.body.id as string);
    const actor = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
    await db().invitationSendAttempt.createMany({
        data: Array.from({ length: 17 }, () => ({
            invitationId: first.body.id,
            companyId: C,
            actorId: actor.id,
        })),
    });
    const auth = await bearer('admin');
    const responses = await Promise.all(
        [first, second].map(result =>
            api()
                .post(`/api/v1/company/invitations/${result.body.id}/resend`)
                .set(auth)
                .set('X-Tenant-Id', C),
        ),
    );
    expect(responses.map(res => res.status).sort()).toEqual([200, 429]);
    expect(await db().invitationSendAttempt.count()).toBe(20);
    await deliverQueued();
    expect(sendMail).toHaveBeenCalledTimes(3);
});
