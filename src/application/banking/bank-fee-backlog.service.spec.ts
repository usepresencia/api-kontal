import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { AsaasIntegrationHooks } from '@/application/asaas/asaas-integration-hooks.js';
import { BankFeeBacklog } from './bank-fee-backlog.service.js';

const integration = (patch: Partial<AsaasIntegrationRecord> = {}) =>
    ({
        id: 'i1',
        companyId: 'c1',
        cashAccountId: 'cash1',
        feeAccountId: 'fee1',
        status: 'CONNECTED',
        ...patch,
    }) as AsaasIntegrationRecord;
const fee = (id: string) => ({ id, kind: 'FEE' }) as BankMovementRecord;

function setup(
    options: {
        integration?: AsaasIntegrationRecord | null;
        pending?: BankMovementRecord[];
        retry?: (record: BankMovementRecord) => Promise<{ status: string }>;
    } = {},
) {
    const row = options.integration === undefined ? integration() : options.integration;
    const integrations = {
        find: vi.fn(() => Promise.resolve(row)),
        listConnected: vi.fn(() => Promise.resolve(row ? [row] : [])),
    };
    const movements = {
        listPendingByKind: vi.fn(() => Promise.resolve(options.pending ?? [fee('m1'), fee('m2')])),
    };
    const reconciler = {
        retry: vi.fn((_connection: unknown, record: BankMovementRecord) =>
            (options.retry ?? (() => Promise.resolve({ status: 'JOURNALED' })))(record),
        ),
    };
    const hooks = new AsaasIntegrationHooks();
    const backlog = new BankFeeBacklog(
        integrations as never,
        movements as never,
        reconciler as never,
        hooks,
    );
    return { backlog, movements, reconciler, hooks };
}

describe('BankFeeBacklog', () => {
    it('reprocessa as tarifas pendentes da conexão e devolve quantas foram lançadas', async () => {
        const { backlog, movements, reconciler } = setup();
        expect(await backlog.reprocess('c1')).toBe(2);
        expect(movements.listPendingByKind).toHaveBeenCalledWith('i1', 'FEE');
        expect(reconciler.retry).toHaveBeenCalledTimes(2);
        expect(reconciler.retry.mock.calls[0][0]).toMatchObject({
            id: 'i1',
            cashAccountId: 'cash1',
            feeAccountId: 'fee1',
        });
    });

    it('sem conta de tarifas, sem conexão ou desconectada não faz nada', async () => {
        for (const row of [
            integration({ feeAccountId: null }),
            integration({ status: 'DISCONNECTED' }),
            null,
        ]) {
            const { backlog, reconciler } = setup({ integration: row });
            expect(await backlog.reprocess('c1')).toBe(0);
            expect(reconciler.retry).not.toHaveBeenCalled();
        }
    });

    it('uma tarifa que falha ou volta a ficar pendente não impede as outras nem conta', async () => {
        const { backlog, reconciler } = setup({
            pending: [fee('m1'), fee('m2'), fee('m3')],
            retry: record =>
                record.id === 'm1'
                    ? Promise.reject(new Error('fora'))
                    : Promise.resolve({ status: record.id === 'm2' ? 'PENDING' : 'JOURNALED' }),
        });
        expect(await backlog.reprocess('c1')).toBe(1);
        expect(reconciler.retry).toHaveBeenCalledTimes(3);
    });

    it('reprocessAll passa por todas as conexões ativas', async () => {
        const { backlog } = setup();
        expect(await backlog.reprocessAll()).toBe(2);
    });

    it('ao iniciar, ouve a configuração da conta de tarifas e reprocessa a empresa', async () => {
        const { backlog, hooks, reconciler } = setup();
        backlog.onModuleInit();
        await hooks.feeAccountSet('c1');
        expect(reconciler.retry).toHaveBeenCalledTimes(2);
    });
});
