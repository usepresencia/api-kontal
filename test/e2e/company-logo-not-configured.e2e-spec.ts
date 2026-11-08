import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';

vi.hoisted(() => {
    process.env.CLOUDINARY_CLOUD_NAME = '';
    process.env.CLOUDINARY_API_KEY = '';
    process.env.CLOUDINARY_API_SECRET = '';
});

const { api, db } = useTestApp();
const COMPANY_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(async () => {
    await createCompanyFixture(db(), { id: COMPANY_ID, name: 'Padaria' });
});

describe('logo sem Cloudinary configurado', () => {
    it('o upload responde 503 MEDIA_NOT_CONFIGURED', async () => {
        const res = await api()
            .post('/api/v1/company/logo/upload')
            .set(await bearer('admin'))
            .set('X-Tenant-Id', COMPANY_ID)
            .send({ data: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64') })
            .expect(503);
        expect(res.body).toMatchObject({ code: 'MEDIA_NOT_CONFIGURED' });
    });

    it('o restante da API de empresa segue funcionando', async () => {
        await api()
            .get('/api/v1/company')
            .set(await bearer('admin'))
            .set('X-Tenant-Id', COMPANY_ID)
            .expect(200);
    });
});
