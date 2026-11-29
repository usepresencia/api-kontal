import { randomUUID } from 'node:crypto';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';
const { api, db } = useTestApp();
const C = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';
beforeEach(async () => {
    await createCompanyFixture(db(), { id: C });
    await createCompanyFixture(db(), { id: D });
});
describe('marcar todas as notificações como lidas', () => {
    it('marca inclusive além da prévia de 50, preservando outros usuários e empresas', async () => {
        const admin = await bearer('admin');
        await api().get('/api/v1/auth/me').set(admin).expect(200);
        const user = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
        const other = await db().user.create({
            data: {
                firebaseUid: 'other-notification-user',
                email: 'other@example.test',
                name: 'Outro',
            },
        });
        const oldRead = new Date('2026-01-01T00:00:00Z');
        const readId = randomUUID();
        const data = {
            userId: user.id,
            companyId: C,
            title: 'Convite aceito',
            description: 'Atualização de teste',
            type: 'INVITATION_ACCEPTED' as const,
        };
        await db().notification.createMany({
            data: [
                ...Array.from({ length: 55 }, () => ({ ...data, id: randomUUID() })),
                { ...data, id: readId, readAt: oldRead },
                { ...data, id: randomUUID(), userId: other.id },
                { ...data, id: randomUUID(), companyId: D },
            ],
        });
        const list = await api()
            .get('/api/v1/notifications')
            .set(admin)
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(list.body.items).toHaveLength(10);
        expect(list.body).toMatchObject({ page: 1, pageSize: 10, total: 56, unreadCount: 55 });
        const next = await api()
            .get('/api/v1/notifications?page=6&pageSize=10&unreadOnly=true')
            .set(admin)
            .set('X-Tenant-Id', C)
            .expect(200);
        expect(next.body.items).toHaveLength(5);
        expect(next.body.total).toBe(55);
        await api()
            .patch('/api/v1/notifications/read-all')
            .set(admin)
            .set('X-Tenant-Id', C)
            .expect(204);
        expect(
            await db().notification.count({
                where: { userId: user.id, companyId: C, readAt: null },
            }),
        ).toBe(0);
        expect(await db().notification.count({ where: { userId: other.id, readAt: null } })).toBe(
            1,
        );
        expect(await db().notification.count({ where: { companyId: D, readAt: null } })).toBe(1);
        expect(
            (await db().notification.findUniqueOrThrow({ where: { id: readId } })).readAt,
        ).toEqual(oldRead);
    });
    it('exige autenticação e acesso à empresa', async () => {
        await api().patch('/api/v1/notifications/read-all').set('X-Tenant-Id', C).expect(401);
        const member = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: D, role: 'ACCOUNTANT' }],
        });
        await api()
            .patch('/api/v1/notifications/read-all')
            .set(member)
            .set('X-Tenant-Id', C)
            .expect(403);
    });
});

it('conta e alcança não lida anterior à primeira página', async () => {
    const auth = await bearer('admin');
    await api().get('/api/v1/auth/me').set(auth).expect(200);
    const user = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
    const data = { userId: user.id, companyId: C, title: 'Evento', description: 'Histórico' };
    await db().notification.createMany({
        data: [
            ...Array.from({ length: 50 }, () => ({
                ...data,
                readAt: new Date(),
                createdAt: new Date(),
            })),
            { ...data, title: 'Antiga não lida', createdAt: new Date('2020-01-01') },
        ],
    });
    const first = await api()
        .get('/api/v1/notifications?pageSize=10')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(first.body).toMatchObject({ total: 51, unreadCount: 1 });
    expect(first.body.items.every((item: { readAt: string | null }) => item.readAt)).toBe(true);
    const unread = await api()
        .get('/api/v1/notifications?unreadOnly=true')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(unread.body.total).toBe(1);
    expect(unread.body.items[0].title).toBe('Antiga não lida');
});

it('a sessão pelo link do e-mail deixou de existir', async () => {
    await api()
        .post('/api/v1/public/email-access/session')
        .send({ token: 'a'.repeat(43) })
        .expect(404);
});
