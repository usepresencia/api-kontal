import { CloudinaryLogoStorage } from '@/infrastructure/media/cloudinary-logo.storage.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';
const { api, db } = useTestApp();
const companyId = '11111111-1111-4111-8111-111111111111';
const url = `https://res.cloudinary.com/demo-cloud/image/upload/v1/kontal/companies/${companyId}/logo.png`;
const png = Buffer.from('89504e470d0a1a0a', 'hex');
beforeEach(async () => {
    await createCompanyFixture(db(), { id: companyId });
});
afterEach(() => vi.restoreAllMocks());
it('faz upload validado, persiste o logo e permite removê-lo', async () => {
    const upload = vi.spyOn(CloudinaryLogoStorage.prototype, 'upload').mockResolvedValue(url);
    const remove = vi.spyOn(CloudinaryLogoStorage.prototype, 'remove').mockResolvedValue();
    const auth = await bearer('admin');
    const response = await api()
        .post('/api/v1/company/logo/upload')
        .set(auth)
        .set('X-Tenant-Id', companyId)
        .send({ data: png.toString('base64') })
        .expect(200);
    expect(response.body.logoUrl).toBe(url);
    expect(upload).toHaveBeenCalledWith(companyId, png);
    await api().delete('/api/v1/company/logo').set(auth).set('X-Tenant-Id', companyId).expect(204);
    expect(remove).toHaveBeenCalledWith(companyId);
    expect((await db().company.findUniqueOrThrow({ where: { id: companyId } })).logoUrl).toBeNull();
});
it('rejeita conteúdo inválido e acima de 2 MB antes de chamar Cloudinary', async () => {
    const upload = vi.spyOn(CloudinaryLogoStorage.prototype, 'upload');
    const auth = await bearer('admin');
    for (const data of [
        Buffer.from('<svg></svg>'),
        Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]),
    ]) {
        await api()
            .post('/api/v1/company/logo/upload')
            .set(auth)
            .set('X-Tenant-Id', companyId)
            .send({ data: data.toString('base64') })
            .expect(400);
    }
    expect(upload).not.toHaveBeenCalled();
});
it('não expõe assinatura e não aceita URL fornecida pelo cliente', async () => {
    const auth = await bearer('admin');
    await api()
        .post('/api/v1/company/logo/signature')
        .set(auth)
        .set('X-Tenant-Id', companyId)
        .expect(404);
    await api()
        .put('/api/v1/company/logo')
        .set(auth)
        .set('X-Tenant-Id', companyId)
        .send({ url })
        .expect(404);
});
it('exige permissão de escrita antes do upload', async () => {
    const upload = vi.spyOn(CloudinaryLogoStorage.prototype, 'upload');
    await api()
        .post('/api/v1/company/logo/upload')
        .set(await bearer('billing'))
        .set('X-Tenant-Id', companyId)
        .send({ data: png.toString('base64') })
        .expect(403);
    expect(upload).not.toHaveBeenCalled();
});
it('preserva logo se a remoção no provedor falhar', async () => {
    vi.spyOn(CloudinaryLogoStorage.prototype, 'remove').mockRejectedValue(new Error('offline'));
    await db().company.update({ where: { id: companyId }, data: { logoUrl: url } });
    await api()
        .delete('/api/v1/company/logo')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', companyId)
        .expect(500);
    expect((await db().company.findUniqueOrThrow({ where: { id: companyId } })).logoUrl).toBe(url);
});
