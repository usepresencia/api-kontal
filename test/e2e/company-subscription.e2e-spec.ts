import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';

const { api, db } = useTestApp();
const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_COMPANY_ID = '22222222-2222-4222-8222-222222222222';

const product = (workspaceId: string, productId = 'kontal') =>
    firebaseFirestore()
        .collection('workspaces')
        .doc(workspaceId)
        .collection('products')
        .doc(productId);

async function clearWorkspaces() {
    const db = firebaseFirestore();
    for (const workspace of await db.collection('workspaces').listDocuments()) {
        await db.recursiveDelete(workspace);
    }
}

beforeEach(async () => {
    await clearWorkspaces();
    await createCompanyFixture(db(), { id: COMPANY_ID, name: 'Padaria' });
});
afterAll(clearWorkspaces);

const read = async (companyId = COMPANY_ID) =>
    api()
        .get('/api/v1/company/subscription')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', companyId);

describe('GET /company/subscription', () => {
    it('devolve o plano e a situação do Kontal habilitado no workspace da empresa', async () => {
        await product(COMPANY_ID).set({ plan: 'business', status: 'active' });
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: 'business', status: 'active' });
    });

    it('devolve nulos quando o workspace não tem o Kontal habilitado', async () => {
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('devolve nulos quando o Kontal está habilitado, mas sem plano', async () => {
        await product(COMPANY_ID).set({ status: 'active' });
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('ignora a assinatura de outra empresa e a de outro produto', async () => {
        await product(OTHER_COMPANY_ID).set({ plan: 'pro', status: 'active' });
        await product(COMPANY_ID, 'presencia').set({ plan: 'pro', status: 'active' });
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('devolve nulos para uma assinatura com plano desconhecido', async () => {
        await product(COMPANY_ID).set({ plan: 'enterprise', status: 'active' });
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('403 TENANT_REQUIRED sem X-Tenant-Id', async () => {
        const res = await api()
            .get('/api/v1/company/subscription')
            .set(await bearer('admin'))
            .expect(403);
        expect(res.body).toMatchObject({ code: 'TENANT_REQUIRED' });
    });
});
