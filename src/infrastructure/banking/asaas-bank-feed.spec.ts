import type {
    AsaasPayment,
    AsaasStatementLine,
    IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import type { BankConnectionRef } from '@/domain/banking/bank-movement.js';
import { AsaasBankFeed } from './asaas-bank-feed.js';

const connection: BankConnectionRef = {
    id: 'i1',
    companyId: 'c1',
    provider: 'ASAAS',
    cashAccountId: 'a1',
    feeAccountId: null,
};
const credentials = { apiKey: 'k', environment: 'SANDBOX' } as const;
const since = new Date('2026-11-01T00:00:00Z');
const until = new Date('2026-11-30T00:00:00Z');

const payment = (patch: Partial<AsaasPayment> = {}): AsaasPayment => ({
    id: 'pay_1',
    customerId: 'cus_1',
    status: 'RECEIVED',
    billingType: 'PIX',
    originalValue: 5,
    value: 5,
    interestValue: 0,
    fineValue: 0,
    discountValue: 0,
    dueDate: '2026-11-20',
    paymentDate: '2026-11-17',
    invoiceUrl: 'https://x',
    externalReference: null,
    ...patch,
});
const received = (id: string, paymentId: string): AsaasStatementLine => ({
    id,
    value: 5,
    type: 'PAYMENT_RECEIVED',
    date: '2026-11-17',
    description: 'Cobrança recebida',
    paymentId,
    transferId: null,
});
const fee: AsaasStatementLine = {
    id: 'ftn_fee',
    value: -1.99,
    type: 'PAYMENT_FEE',
    date: '2026-11-17',
    description: 'Taxa do Pix',
    paymentId: 'pay_1',
    transferId: null,
};

function setup(gateway: Partial<IAsaasGateway>) {
    const feed = new AsaasBankFeed(
        gateway as IAsaasGateway,
        {
            credentials: vi.fn().mockResolvedValue(credentials),
        } as never,
    );
    return feed;
}

describe('AsaasBankFeed', () => {
    it('fetchMovements traz as linhas do extrato e resolve o pagador do recebimento', async () => {
        const getCustomer = vi
            .fn()
            .mockResolvedValue({ id: 'cus_1', name: 'Maria', document: '52998224725' });
        const feed = setup({
            listStatement: vi.fn().mockResolvedValue([received('ftn_1', 'pay_1'), fee]),
            getPayment: vi.fn().mockResolvedValue(payment()),
            getCustomer,
        });
        const movements = await feed.fetchMovements(connection, since, until);
        expect(movements).toHaveLength(2);
        expect(movements[0]).toMatchObject({
            kind: 'PAYMENT',
            method: 'PIX',
            counterparty: { name: 'Maria', document: '52998224725' },
        });
        expect(movements[1]).toMatchObject({ kind: 'FEE', counterparty: { document: null } });
    });

    it('consulta o cliente uma só vez por chamada, mesmo com vários pagamentos dele', async () => {
        const getCustomer = vi
            .fn()
            .mockResolvedValue({ id: 'cus_1', name: 'Maria', document: '52998224725' });
        const feed = setup({
            listStatement: vi
                .fn()
                .mockResolvedValue([received('ftn_1', 'pay_1'), received('ftn_2', 'pay_2')]),
            getPayment: vi.fn().mockResolvedValue(payment()),
            getCustomer,
        });
        await feed.fetchMovements(connection, since, until);
        expect(getCustomer).toHaveBeenCalledTimes(1);
    });

    it('falha ao consultar o cliente mantém a movimentação sem documento', async () => {
        const feed = setup({
            listStatement: vi.fn().mockResolvedValue([received('ftn_1', 'pay_1')]),
            getPayment: vi.fn().mockResolvedValue(payment()),
            getCustomer: vi.fn().mockRejectedValue(new Error('Asaas: erro 500')),
        });
        const [movement] = await feed.fetchMovements(connection, since, until);
        expect(movement).toMatchObject({
            kind: 'PAYMENT',
            method: 'PIX',
            counterparty: { name: null, document: null },
        });
    });

    it('falha ao consultar o pagamento mantém a movimentação sem meio nem pagador', async () => {
        const feed = setup({
            listStatement: vi.fn().mockResolvedValue([received('ftn_1', 'pay_1')]),
            getPayment: vi.fn().mockRejectedValue(new Error('Asaas: erro 500')),
            getCustomer: vi.fn(),
        });
        const [movement] = await feed.fetchMovements(connection, since, until);
        expect(movement).toMatchObject({ method: null, counterparty: { document: null } });
    });

    it('movementFromPayment devolve a movimentação com o mesmo id do extrato', async () => {
        const feed = setup({
            getPayment: vi.fn().mockResolvedValue(payment()),
            getCustomer: vi
                .fn()
                .mockResolvedValue({ id: 'cus_1', name: 'Maria', document: '52998224725' }),
            listStatement: vi.fn().mockResolvedValue([received('ftn_1', 'pay_1')]),
        });
        const fromPayment = await feed.movementFromPayment(connection, 'pay_1');
        const [fromStatement] = await feed.fetchMovements(connection, since, until);
        expect(fromPayment).toMatchObject({
            externalId: fromStatement.externalId,
            amount: 500,
            method: 'PIX',
            occurredAt: new Date('2026-11-17T00:00:00Z'),
        });
    });

    it('movementFromPayment devolve null quando o Asaas não conhece o pagamento (404)', async () => {
        const feed = setup({
            getPayment: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 404 })),
        });
        expect(await feed.movementFromPayment(connection, 'pay_x')).toBeNull();
    });

    it('movementFromPayment propaga outras falhas para a fila tentar de novo', async () => {
        const feed = setup({ getPayment: vi.fn().mockRejectedValue(new Error('Asaas fora')) });
        await expect(feed.movementFromPayment(connection, 'pay_1')).rejects.toThrow('Asaas fora');
    });

    it('movementFromPayment devolve null quando o pagamento não está recebido', async () => {
        const feed = setup({
            getPayment: vi
                .fn()
                .mockResolvedValue(payment({ status: 'PENDING', paymentDate: null })),
        });
        expect(await feed.movementFromPayment(connection, 'pay_1')).toBeNull();
    });

    describe('saídas por transferência', () => {
        const transfer: AsaasStatementLine = {
            id: 'ftn_out',
            value: -6,
            type: 'TRANSFER',
            date: '2026-11-17',
            description: 'Transação via Pix',
            paymentId: null,
            transferId: 'tr_1',
        };

        it('traz o favorecido e o meio PIX do detalhe da transferência', async () => {
            const getTransferRecipient = vi.fn().mockResolvedValue({
                name: 'Empresa Exemplo Ltda',
                document: '11222333000181',
                operationType: 'PIX',
            });
            const feed = setup({
                listStatement: vi.fn().mockResolvedValue([transfer]),
                getTransferRecipient,
            });
            const [movement] = await feed.fetchMovements(connection, since, until);
            expect(getTransferRecipient).toHaveBeenCalledWith(credentials, 'tr_1');
            expect(movement).toMatchObject({
                direction: 'OUT',
                kind: 'PAYMENT',
                method: 'PIX',
                counterparty: { name: 'Empresa Exemplo Ltda', document: '11222333000181' },
            });
        });

        it('documento mascarado fica sem documento e meio diferente de PIX fica sem meio', async () => {
            const feed = setup({
                listStatement: vi.fn().mockResolvedValue([transfer]),
                getTransferRecipient: vi
                    .fn()
                    .mockResolvedValue({ name: 'Fulano', document: null, operationType: 'TED' }),
            });
            const [movement] = await feed.fetchMovements(connection, since, until);
            expect(movement.counterparty).toEqual({ name: 'Fulano', document: null });
            expect(movement.method).toBeNull();
        });

        it('falha ou ausência do detalhe não derruba a leitura: contraparte vazia', async () => {
            const feed = setup({
                listStatement: vi.fn().mockResolvedValue([transfer]),
                getTransferRecipient: vi.fn().mockRejectedValue(new Error('fora')),
            });
            const [movement] = await feed.fetchMovements(connection, since, until);
            expect(movement.counterparty).toEqual({ name: null, document: null });
        });

        it('não consulta o favorecido de tarifas nem de entradas', async () => {
            const getTransferRecipient = vi.fn();
            const feed = setup({
                listStatement: vi.fn().mockResolvedValue([fee, { ...transfer, value: 6 }]),
                getTransferRecipient,
            });
            await feed.fetchMovements(connection, since, until);
            expect(getTransferRecipient).not.toHaveBeenCalled();
        });
    });
});
