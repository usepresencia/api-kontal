import { FirestoreSubscriptionReader } from '@/infrastructure/subscriptions/firestore-subscription.reader.js';

const COMPANY = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';

const get = vi.fn();
const query = { where: vi.fn(), limit: vi.fn(), get };
query.where.mockReturnValue(query);
query.limit.mockReturnValue(query);
const collection = vi.fn(() => query);
vi.mock('@/infrastructure/auth/firebase.config.js', () => ({
    firebaseFirestore: () => ({ collection }),
}));

const reader = new FirestoreSubscriptionReader();
const snapshot = (...docs: { id: string; data: unknown }[]) => ({
    docs: docs.map(doc => ({ id: doc.id, data: () => doc.data })),
});

beforeEach(() => {
    get.mockReset();
    query.where.mockClear();
});

describe('FirestoreSubscriptionReader', () => {
    it('busca a assinatura do Kontal da empresa', async () => {
        get.mockResolvedValue(snapshot());
        await reader.findByCompany(COMPANY);
        expect(collection).toHaveBeenCalledWith('subscriptions');
        expect(query.where).toHaveBeenCalledWith('product', '==', 'kontal');
        expect(query.where).toHaveBeenCalledWith('companyId', '==', COMPANY);
    });

    it('devolve o plano e a situação, ignorando os demais campos', async () => {
        get.mockResolvedValue(
            snapshot({
                id: 's1',
                data: { plan: 'business', status: 'active', ownerUid: 'u1', companyId: COMPANY },
            }),
        );
        await expect(reader.findByCompany(COMPANY)).resolves.toEqual({
            plan: 'business',
            status: 'active',
        });
    });

    it('devolve null quando não há assinatura', async () => {
        get.mockResolvedValue(snapshot());
        await expect(reader.findByCompany(COMPANY)).resolves.toBeNull();
    });

    it.each([
        { plan: 'enterprise', status: 'active' },
        { plan: 'pro', status: 'paused' },
        { status: 'active' },
    ])('devolve null para o documento inválido %j', async data => {
        get.mockResolvedValue(snapshot({ id: 's1', data }));
        await expect(reader.findByCompany(COMPANY)).resolves.toBeNull();
    });
});
