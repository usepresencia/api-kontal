import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';

const { api, db } = useTestApp();
const PROFILE = { name: 'Nome atualizado', phone: '+55 (11) 99999-1234' };

describe('PUT /auth/me', () => {
    it('exige autenticação', async () => {
        await api().put('/api/v1/auth/me').send(PROFILE).expect(401);
        expect(await db().user.count()).toBe(0);
    });

    it('persiste apenas o perfil da sessão e preserva a identidade, os acessos e o outro usuário', async () => {
        const admin = await bearer('admin');
        const billing = await bearer('billing');
        const before = await api().get('/api/v1/auth/me').set(admin).expect(200);
        await api().get('/api/v1/auth/me').set(billing).expect(200);
        const other = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-billing' } });
        const access = await db().platformAccess.findMany({ orderBy: { userId: 'asc' } });

        const result = await api().put('/api/v1/auth/me').set(admin).send(PROFILE).expect(200);
        expect(result.body).toMatchObject({
            ...PROFILE,
            id: before.body.id,
            firebaseUid: before.body.firebaseUid,
            email: before.body.email,
            isPlatformUser: true,
            platformRole: 'INTERNAL_ADMIN',
        });
        const reloaded = await api().get('/api/v1/auth/me').set(admin).expect(200);
        expect(reloaded.body).toMatchObject(PROFILE);
        expect(await db().user.findUniqueOrThrow({ where: { id: before.body.id } })).toMatchObject(
            PROFILE,
        );
        expect(await db().user.findUniqueOrThrow({ where: { id: other.id } })).toEqual(other);
        expect(await db().platformAccess.findMany({ orderBy: { userId: 'asc' } })).toEqual(access);
    });

    it.each(['userId', 'email', 'platformRole', 'firebaseUid'])(
        'recusa tentativa de alterar %s sem gravar o perfil',
        async field => {
            const headers = await bearer('admin');
            const before = await api().get('/api/v1/auth/me').set(headers).expect(200);
            await api()
                .put('/api/v1/auth/me')
                .set(headers)
                .send({ ...PROFILE, [field]: 'outro-usuario' })
                .expect(400);
            const after = await api().get('/api/v1/auth/me').set(headers).expect(200);
            expect(after.body).toEqual(before.body);
        },
    );

    it('permite ao contador editar seus dados pessoais sem permissão de escrita financeira', async () => {
        const company = await createCompanyFixture(db());
        const headers = await bearerWithClaims('member', {
            kontalMemberships: [{ companyId: company.id, role: 'ACCOUNTANT' }],
        });
        await api().put('/api/v1/auth/me').set(headers).send(PROFILE).expect(200);
        expect(
            await db().membership.findFirst({ where: { user: { firebaseUid: 'uid-member' } } }),
        ).toMatchObject({ role: 'ACCOUNTANT' });
    });

    it('permite remover o telefone e normaliza o nome', async () => {
        const headers = await bearer('admin');
        await api().put('/api/v1/auth/me').set(headers).send(PROFILE).expect(200);
        const result = await api()
            .put('/api/v1/auth/me')
            .set(headers)
            .send({ name: ' Ana ', phone: '' })
            .expect(200);
        expect(result.body).toMatchObject({ name: 'Ana', phone: null });
        expect(
            await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } }),
        ).toMatchObject({ name: 'Ana', phone: null });
    });

    it('rejeita dados inválidos e mantém o perfil persistido', async () => {
        const headers = await bearer('admin');
        await api().put('/api/v1/auth/me').set(headers).send(PROFILE).expect(200);
        await api()
            .put('/api/v1/auth/me')
            .set(headers)
            .send({ name: ' ', phone: 'inválido' })
            .expect(400);
        expect(
            await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } }),
        ).toMatchObject(PROFILE);
    });

    it('recusa uma conta sem acesso ao Kontal', async () => {
        await api()
            .put('/api/v1/auth/me')
            .set(await bearer('customer'))
            .send(PROFILE)
            .expect(403);
        const user = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-customer' } });
        expect(user.name).not.toBe(PROFILE.name);
        expect(user.phone).toBeNull();
    });
});
