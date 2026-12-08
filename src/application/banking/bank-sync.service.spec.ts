import type { BankSyncConnection } from '@/domain/banking/bank-connection.repository.interface.js';
import type { NormalizedMovement } from '@/domain/banking/bank-movement.js';
import { BankSyncService } from './bank-sync.service.js';

const DAY = 86_400_000;
const now = new Date('2026-11-20T12:00:00Z');

const integration = (patch: Partial<BankSyncConnection> = {}): BankSyncConnection => ({
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'cash1',
    feeAccountId: null,
    connectedAt: new Date('2026-11-01T00:00:00Z'),
    statementSyncedAt: null,
    ...patch,
});

const movement = (externalId: string): NormalizedMovement => ({
    externalId,
    direction: 'IN',
    kind: 'PAYMENT',
    amount: 1000,
    occurredAt: new Date('2026-11-19T00:00:00Z'),
    method: 'PIX',
    counterparty: { name: null, document: null },
    description: '',
    externalPaymentId: externalId,
});

function setup(
    options: {
        integrations?: BankSyncConnection[];
        fetch?: (companyId: string) => Promise<NormalizedMovement[]>;
        reconcile?: (externalId: string) => Promise<{ status: string }>;
    } = {},
) {
    const repository = {
        listActive: vi.fn().mockResolvedValue(options.integrations ?? [integration()]),
        findById: vi.fn().mockResolvedValue(integration()),
        markStatementSynced: vi.fn().mockResolvedValue(undefined),
    };
    const feed = {
        provider: 'ASAAS',
        fetchMovements: vi.fn((connection: { companyId: string }, _since: Date, _until: Date) =>
            (options.fetch ?? (() => Promise.resolve([movement('a'), movement('b')])))(
                connection.companyId,
            ),
        ),
        movementFromPayment: vi.fn(),
    };
    const reconciler = {
        reconcile: vi.fn((_connection: unknown, item: NormalizedMovement) =>
            (options.reconcile ?? (() => Promise.resolve({ status: 'PENDING' })))(item.externalId),
        ),
    };
    const service = new BankSyncService(repository as never, [feed] as never, reconciler as never);
    return { service, repository, feed, reconciler };
}

describe('BankSyncService.run', () => {
    it('a primeira sincronização lê desde a data da conexão', async () => {
        const { service, feed } = setup();
        await service.run(now);
        const [connection, since, until] = feed.fetchMovements.mock.calls[0] as unknown as [
            { id: string; cashAccountId: string },
            Date,
            Date,
        ];
        expect(connection).toMatchObject({ id: 'i1', cashAccountId: 'cash1' });
        expect(since).toEqual(new Date('2026-11-01T00:00:00Z'));
        expect(until).toEqual(now);
    });

    it('as seguintes leem desde o cursor menos 2 dias de sobreposição', async () => {
        const cursor = new Date('2026-11-18T00:00:00Z');
        const { service, feed } = setup({
            integrations: [integration({ statementSyncedAt: cursor })],
        });
        await service.run(now);
        expect(feed.fetchMovements.mock.calls[0][1]).toEqual(new Date(cursor.getTime() - 2 * DAY));
    });

    it('grava o cursor só ao terminar sem erro e conta lidas e duplicadas', async () => {
        const { service, repository } = setup({
            reconcile: id => Promise.resolve({ status: id === 'a' ? 'DUPLICATE' : 'CONCILIATED' }),
        });
        expect(await service.run(now)).toEqual({ read: 2, duplicates: 1 });
        expect(repository.markStatementSynced).toHaveBeenCalledWith('i1', now);
    });

    it('erro ao reconciliar não avança o cursor', async () => {
        const { service, repository } = setup({ reconcile: () => Promise.reject(new Error('x')) });
        await service.run(now);
        expect(repository.markStatementSynced).not.toHaveBeenCalled();
    });

    it('falha em uma empresa não impede as outras', async () => {
        const { service, repository } = setup({
            integrations: [integration(), integration({ id: 'i2', companyId: 'c2' })],
            fetch: companyId =>
                companyId === 'c1'
                    ? Promise.reject(new Error('Asaas fora'))
                    : Promise.resolve([movement('a')]),
        });
        expect(await service.run(now)).toEqual({ read: 1, duplicates: 0 });
        expect(repository.markStatementSynced).toHaveBeenCalledTimes(1);
        expect(repository.markStatementSynced).toHaveBeenCalledWith('i2', now);
    });
});

describe('BankSyncService.syncPayment', () => {
    it('conexão que não existe mais não gera movimentação', async () => {
        const { service, repository, feed } = setup();
        repository.findById.mockResolvedValue(null);
        await service.syncPayment('i9', 'pay_1');
        expect(feed.movementFromPayment).not.toHaveBeenCalled();
    });

    it('lê o pagamento no banco e entrega ao motor', async () => {
        const { service, feed, reconciler } = setup();
        feed.movementFromPayment.mockResolvedValue(movement('pay_1'));
        await service.syncPayment('i1', 'pay_1');
        expect(feed.movementFromPayment.mock.calls[0][1]).toBe('pay_1');
        expect(reconciler.reconcile).toHaveBeenCalledTimes(1);
    });

    it('pagamento ainda não recebido não gera movimentação', async () => {
        const { service, feed, reconciler } = setup();
        feed.movementFromPayment.mockResolvedValue(null);
        await service.syncPayment('i1', 'pay_1');
        expect(reconciler.reconcile).not.toHaveBeenCalled();
    });
});
