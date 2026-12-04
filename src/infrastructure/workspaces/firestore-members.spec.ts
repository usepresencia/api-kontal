import { FirestoreMembers } from '@/infrastructure/workspaces/firestore-members.js';

const A = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';
const B = '4a7e1b3f-9c2d-4a6f-8b8e-2d3c4b5e6f70';

const batch = { set: vi.fn(), delete: vi.fn(), commit: vi.fn() };
const memberRef = (workspace: string, uid: string) =>
    `workspaces/${workspace}/products/kontal/members/${uid}`;
const found = vi.fn();
const pathRef = (segments: string[]): unknown => ({
    path: segments.join('/'),
    collection: (id: string) => pathRef([...segments, id]),
    doc: (id: string) => pathRef([...segments, id]),
});
vi.mock('firebase-admin/firestore', () => ({
    FieldValue: { serverTimestamp: () => 'agora' },
}));
vi.mock('@/infrastructure/auth/firebase.config.js', () => ({
    firebaseFirestore: () => ({
        collectionGroup: () => ({ where: () => ({ get: found }) }),
        batch: () => batch,
        collection: (id: string) => pathRef([id]),
    }),
}));

/** Documento de membro como o Firestore devolve: com o produto e o workspace acima dele. */
const member = (workspace: string, product: string, role: unknown) => ({
    get: () => role,
    ref: { parent: { parent: { id: product, parent: { parent: { id: workspace } } } } },
});

const members = new FirestoreMembers();

beforeEach(() => {
    found.mockReset().mockResolvedValue({ docs: [] });
    batch.set.mockReset();
    batch.delete.mockReset();
    batch.commit.mockReset().mockResolvedValue(undefined);
});

describe('FirestoreMembers.of', () => {
    it('devolve as empresas do Kontal, com o id do workspace como companyId', async () => {
        found.mockResolvedValue({
            docs: [member(A, 'kontal', 'OWNER'), member(B, 'kontal', 'ACCOUNTANT')],
        });
        await expect(members.of('u1')).resolves.toEqual([
            { companyId: A, role: 'OWNER' },
            { companyId: B, role: 'ACCOUNTANT' },
        ]);
    });

    it('ignora outro produto e papel desconhecido', async () => {
        found.mockResolvedValue({
            docs: [member(A, 'presencia', 'ADMIN'), member(B, 'kontal', 'CHEFE')],
        });
        await expect(members.of('u1')).resolves.toEqual([]);
    });
});

describe('FirestoreMembers.replace', () => {
    it('grava os vínculos novos com createdAt e os existentes só com updatedAt', async () => {
        found.mockResolvedValue({ docs: [member(A, 'kontal', 'OPERATIONAL')] });
        await members.replace('u1', [
            { companyId: A, role: 'OWNER' },
            { companyId: B, role: 'ACCOUNTANT' },
        ]);
        const setOf = (workspace: string) =>
            batch.set.mock.calls.find(call => call[0].path === memberRef(workspace, 'u1'))!;
        expect(setOf(A)[1]).toEqual({ uid: 'u1', role: 'OWNER', updatedAt: 'agora' });
        expect(setOf(B)[1]).toEqual({
            uid: 'u1',
            role: 'ACCOUNTANT',
            updatedAt: 'agora',
            createdAt: 'agora',
        });
        expect(setOf(A)[2]).toEqual({ merge: true });
        expect(batch.delete).not.toHaveBeenCalled();
        expect(batch.commit).toHaveBeenCalledTimes(1);
    });

    it('remove os vínculos que não estão mais na lista', async () => {
        found.mockResolvedValue({
            docs: [member(A, 'kontal', 'OWNER'), member(B, 'kontal', 'OWNER')],
        });
        await members.replace('u1', [{ companyId: A, role: 'OWNER' }]);
        expect(batch.delete).toHaveBeenCalledTimes(1);
        expect(batch.delete.mock.calls[0]![0].path).toBe(memberRef(B, 'u1'));
    });

    it('com a lista vazia remove todos os vínculos', async () => {
        found.mockResolvedValue({ docs: [member(A, 'kontal', 'OWNER')] });
        await members.replace('u1', []);
        expect(batch.set).not.toHaveBeenCalled();
        expect(batch.delete).toHaveBeenCalledTimes(1);
    });
});
