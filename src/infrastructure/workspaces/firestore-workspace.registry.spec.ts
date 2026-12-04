import { FirestoreWorkspaceRegistry } from '@/infrastructure/workspaces/firestore-workspace.registry.js';

const created: { path: string; data: unknown }[] = [];
const failures = new Map<string, unknown>();
const pathRef = (segments: string[]): unknown => ({
    path: segments.join('/'),
    collection: (id: string) => pathRef([...segments, id]),
    doc: (id: string) => pathRef([...segments, id]),
    create: async (data: unknown) => {
        const path = segments.join('/');
        if (failures.has(path)) throw failures.get(path);
        created.push({ path, data });
    },
});
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: { serverTimestamp: () => 'agora' },
}));
vi.mock('@/infrastructure/auth/firebase.config.js', () => ({
    firebaseFirestore: () => ({ collection: (id: string) => pathRef([id]) }),
}));

const registry = new FirestoreWorkspaceRegistry();
const ID = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';

beforeEach(() => {
    created.length = 0;
    failures.clear();
});

describe('FirestoreWorkspaceRegistry', () => {
    it('cria o workspace e o Kontal habilitado nele, com o plano', async () => {
        await registry.register({ id: ID, name: 'Padaria', plan: 'trial' });
        expect(created).toEqual([
            {
                path: `workspaces/${ID}`,
                data: { name: 'Padaria', status: 'active', createdAt: 'agora' },
            },
            {
                path: `workspaces/${ID}/products/kontal`,
                data: { plan: 'trial', status: 'trial', createdAt: 'agora', updatedAt: 'agora' },
            },
        ]);
    });

    it('um plano pago nasce em dia', async () => {
        await registry.register({ id: ID, name: 'Padaria', plan: 'business' });
        expect(created.find(item => item.path.endsWith('/products/kontal'))?.data).toMatchObject({
            plan: 'business',
            status: 'active',
        });
    });

    it('repetir não altera o que já existe', async () => {
        failures.set(`workspaces/${ID}`, { code: 6 });
        failures.set(`workspaces/${ID}/products/kontal`, { code: 6 });
        await expect(
            registry.register({ id: ID, name: 'Padaria', plan: 'trial' }),
        ).resolves.toBeUndefined();
        expect(created).toEqual([]);
    });

    it('propaga qualquer outro erro do Firestore', async () => {
        const boom = Object.assign(new Error('indisponível'), { code: 14 });
        failures.set(`workspaces/${ID}`, boom);
        await expect(registry.register({ id: ID, name: 'Padaria', plan: 'trial' })).rejects.toBe(
            boom,
        );
    });
});
