import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import { AsaasBankConnections } from './asaas-bank-connections.js';

const integration = (patch: Partial<AsaasIntegrationRecord> = {}) =>
    ({
        id: 'i1',
        companyId: 'c1',
        cashAccountId: 'cash1',
        feeAccountId: 'fee1',
        status: 'CONNECTED',
        connectedAt: new Date('2026-11-01T00:00:00Z'),
        statementSyncedAt: null,
        ...patch,
    }) as AsaasIntegrationRecord;

function setup(row: AsaasIntegrationRecord | null) {
    const integrations = {
        find: vi.fn().mockResolvedValue(row),
        findById: vi.fn().mockResolvedValue(row),
        listConnected: vi.fn().mockResolvedValue(row ? [row] : []),
        markStatementSynced: vi.fn().mockResolvedValue(undefined),
    };
    return { connections: new AsaasBankConnections(integrations as never), integrations };
}

describe('AsaasBankConnections', () => {
    it('findById devolve a conexão do motor, ativa ou não', async () => {
        const { connections } = setup(integration({ status: 'DISCONNECTED' }));
        expect(await connections.findById('i1')).toEqual({
            id: 'i1',
            companyId: 'c1',
            provider: 'ASAAS',
            cashAccountId: 'cash1',
            feeAccountId: 'fee1',
        });
    });

    it('findById devolve null sem integração', async () => {
        expect(await setup(null).connections.findById('i1')).toBeNull();
    });

    it('findActiveByCompany ignora a integração desconectada', async () => {
        expect(await setup(integration()).connections.findActiveByCompany('c1')).toMatchObject({
            id: 'i1',
        });
        const disconnected = setup(integration({ status: 'DISCONNECTED' }));
        expect(await disconnected.connections.findActiveByCompany('c1')).toBeNull();
    });

    it('listActive acrescenta a data de conexão e o cursor do extrato', async () => {
        const cursor = new Date('2026-11-10T00:00:00Z');
        const { connections } = setup(integration({ statementSyncedAt: cursor }));
        expect(await connections.listActive()).toEqual([
            expect.objectContaining({
                id: 'i1',
                connectedAt: new Date('2026-11-01T00:00:00Z'),
                statementSyncedAt: cursor,
            }),
        ]);
    });

    it('markStatementSynced repassa o cursor à integração', async () => {
        const { connections, integrations } = setup(integration());
        const at = new Date('2026-11-20T00:00:00Z');
        await connections.markStatementSynced('i1', at);
        expect(integrations.markStatementSynced).toHaveBeenCalledWith('i1', at);
    });
});
