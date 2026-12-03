import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';

const { api, db } = useTestApp();
const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_COMPANY_ID = '22222222-2222-4222-8222-222222222222';

const subscription = (fields: Record<string, unknown>) => ({
    ownerUid: 'uid-admin',
    product: 'kontal',
    plan: 'business',
    status: 'active',
    companyId: COMPANY_ID,
    ...fields,
});

async function clearSubscriptions() {
    const snapshot = await firebaseFirestore().collection('subscriptions').get();
    await Promise.all(snapshot.docs.map(doc => doc.ref.delete()));
}

beforeEach(async () => {
    await clearSubscriptions();
    await createCompanyFixture(db(), { id: COMPANY_ID, name: 'Padaria' });
});
afterAll(clearSubscriptions);

const read = async (companyId = COMPANY_ID) =>
    api()
        .get('/api/v1/company/subscription')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', companyId);

describe('GET /company/subscription', () => {
    it('devolve o plano e a situação da assinatura do Kontal da empresa', async () => {
        await firebaseFirestore().collection('subscriptions').add(subscription({}));
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: 'business', status: 'active' });
    });

    it('devolve nulos quando a empresa não tem assinatura', async () => {
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('ignora a assinatura de outra empresa e a de outro produto', async () => {
        const subscriptions = firebaseFirestore().collection('subscriptions');
        await subscriptions.add(subscription({ companyId: OTHER_COMPANY_ID, plan: 'pro' }));
        await subscriptions.add(subscription({ product: 'presencia', plan: 'pro' }));
        const res = await read();
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ plan: null, status: null });
    });

    it('devolve nulos para uma assinatura com plano desconhecido', async () => {
        await firebaseFirestore()
            .collection('subscriptions')
            .add(subscription({ plan: 'enterprise' }));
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
