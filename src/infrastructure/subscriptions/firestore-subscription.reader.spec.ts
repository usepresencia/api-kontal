import { FirestoreSubscriptionReader } from '@/infrastructure/subscriptions/firestore-subscription.reader.js';

const COMPANY = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';

const get = vi.fn();
const path: string[] = [];
const doc = (id: string) => {
    path.push(id);
    return { collection, get };
};
const collection = (id: string) => {
    path.push(id);
    return { doc };
};
vi.mock('@/infrastructure/auth/firebase.config.js', () => ({
    firebaseFirestore: () => ({ collection }),
}));

const reader = new FirestoreSubscriptionReader();
const snapshot = (data: unknown) => ({ data: () => data });

beforeEach(() => {
    get.mockReset();
    path.length = 0;
});

describe('FirestoreSubscriptionReader', () => {
    it('lê o documento do Kontal no workspace da empresa', async () => {
        get.mockResolvedValue(snapshot(undefined));
        await reader.findByCompany(COMPANY);
        expect(path).toEqual(['workspaces', COMPANY, 'products', 'kontal']);
    });

    it('devolve o plano e a situação, ignorando os demais campos', async () => {
        get.mockResolvedValue(
            snapshot({ plan: 'business', status: 'active', currentPeriodEndsAt: null }),
        );
        await expect(reader.findByCompany(COMPANY)).resolves.toEqual({
            plan: 'business',
            status: 'active',
        });
    });

    it('devolve null quando o produto não está habilitado no workspace', async () => {
        get.mockResolvedValue(snapshot(undefined));
        await expect(reader.findByCompany(COMPANY)).resolves.toBeNull();
    });

    it('devolve null quando o produto está habilitado mas ainda sem plano', async () => {
        get.mockResolvedValue(snapshot({ status: 'active' }));
        await expect(reader.findByCompany(COMPANY)).resolves.toBeNull();
    });

    it.each([
        { plan: 'enterprise', status: 'active' },
        { plan: 'pro', status: 'paused' },
        { plan: 'pro' },
    ])('devolve null para o documento inválido %j', async data => {
        get.mockResolvedValue(snapshot(data));
        await expect(reader.findByCompany(COMPANY)).resolves.toBeNull();
    });
});
