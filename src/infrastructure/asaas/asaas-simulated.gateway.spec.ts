import { AsaasSimulatedGateway } from './asaas-simulated.gateway.js';

const credentials = { apiKey: 'qualquer', environment: 'SANDBOX' } as const;
const input = {
    customerId: 'cus_1',
    billingType: 'UNDEFINED',
    value: 150,
    dueDate: '2026-11-20',
    description: 'Mensalidade',
    externalReference: 'title-1',
} as const;

describe('AsaasSimulatedGateway: data do pagamento', () => {
    it('usa o dia do fuso de negócio, não o dia UTC, mesmo à noite em Brasília', async () => {
        // 22h de 13/11 em Brasília já é 14/11 em UTC; o pagamento simulado ainda é do dia 13.
        const gateway = new AsaasSimulatedGateway({
            today: () => new Date('2026-11-13T00:00:00.000Z'),
        });
        const { id } = await gateway.createPayment(credentials, input);
        expect(gateway.simulatePayment(id, { billingType: 'PIX' }).paymentDate).toBe('2026-11-13');
    });
});

describe('AsaasSimulatedGateway', () => {
    it('aceita qualquer chave não vazia e recusa chave vazia', async () => {
        const gateway = new AsaasSimulatedGateway();
        await expect(gateway.validate(credentials)).resolves.toMatchObject({
            accountName: expect.any(String),
        });
        await expect(gateway.validate({ ...credentials, apiKey: '  ' })).rejects.toThrow();
    });

    it('cria a cobrança pendente com um link local', async () => {
        const gateway = new AsaasSimulatedGateway();
        const payment = await gateway.createPayment(credentials, input);
        expect(payment).toMatchObject({
            status: 'PENDING',
            originalValue: 150,
            value: 150,
            externalReference: 'title-1',
        });
        expect(payment.invoiceUrl).toMatch(/^http:\/\/localhost/);
        await expect(gateway.getPayment(credentials, payment.id)).resolves.toEqual(payment);
    });

    it('troca o meio de uma cobrança pendente', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { id } = await gateway.createPayment(credentials, input);
        const updated = await gateway.updatePayment(credentials, id, { billingType: 'PIX' });
        expect(updated.billingType).toBe('PIX');
    });

    it('cancelar torna a cobrança cancelada e impede o pagamento simulado', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { id } = await gateway.createPayment(credentials, input);
        await gateway.cancelPayment(credentials, id);
        expect((await gateway.getPayment(credentials, id)).status).toBe('CANCELLED');
        expect(() => gateway.simulatePayment(id, {})).toThrow('cancelada');
    });

    it('o pagamento simulado soma juros e multa e usa o meio informado', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { id } = await gateway.createPayment(credentials, input);
        const paid = gateway.simulatePayment(id, {
            interestValue: 5,
            fineValue: 3,
            billingType: 'BOLETO',
        });
        expect(paid).toMatchObject({
            status: 'RECEIVED',
            billingType: 'BOLETO',
            originalValue: 150,
            value: 158,
            interestValue: 5,
            fineValue: 3,
        });
        expect(paid.paymentDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('lista só as cobranças em aberto', async () => {
        const gateway = new AsaasSimulatedGateway();
        const open = await gateway.createPayment(credentials, input);
        const paid = await gateway.createPayment(credentials, input);
        gateway.simulatePayment(paid.id, { billingType: 'PIX' });
        const list = await gateway.listOpenPayments(credentials, new Date(0));
        expect(list.map(item => item.id)).toEqual([open.id]);
    });
});

describe('AsaasSimulatedGateway: extrato e clientes', () => {
    it('o extrato traz um recebimento por cobrança paga dentro da janela', async () => {
        const gateway = new AsaasSimulatedGateway({
            today: () => new Date('2026-11-13T00:00:00.000Z'),
        });
        const paid = await gateway.createPayment(credentials, input);
        await gateway.createPayment(credentials, input);
        gateway.simulatePayment(paid.id, { billingType: 'PIX' });
        const lines = await gateway.listStatement(
            credentials,
            new Date('2026-11-01T00:00:00Z'),
            new Date('2026-11-30T00:00:00Z'),
        );
        expect(lines).toEqual([
            expect.objectContaining({ type: 'PAYMENT_RECEIVED', paymentId: paid.id, value: 150 }),
        ]);
        expect(
            await gateway.listStatement(
                credentials,
                new Date('2026-12-01T00:00:00Z'),
                new Date('2026-12-31T00:00:00Z'),
            ),
        ).toEqual([]);
    });

    it('getCustomer devolve o cliente criado e recusa um desconhecido', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { id } = await gateway.createCustomer(credentials, {
            name: 'Maria',
            document: '52998224725',
            email: 'm@x.test',
            phone: '41999999999',
            externalReference: 'p1',
        });
        expect(await gateway.getCustomer(credentials, id)).toEqual({
            id,
            name: 'Maria',
            document: '52998224725',
        });
        await expect(gateway.getCustomer(credentials, 'cus_x')).rejects.toThrow();
    });
});

describe('AsaasSimulatedGateway: saídas por transferência', () => {
    it('a saída simulada entra no extrato, com valor negativo, e tem favorecido', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { transferId } = gateway.simulateTransfer({
            value: 6,
            date: '2026-11-17',
            recipient: { name: 'Empresa Exemplo Ltda', document: '11222333000181' },
        });
        const lines = await gateway.listStatement(
            credentials,
            new Date('2026-11-01T00:00:00Z'),
            new Date('2026-11-30T00:00:00Z'),
        );
        expect(lines).toEqual([
            expect.objectContaining({ type: 'TRANSFER', value: -6, transferId }),
        ]);
        expect(await gateway.getTransferRecipient(credentials, transferId)).toEqual({
            name: 'Empresa Exemplo Ltda',
            document: '11222333000181',
            operationType: 'PIX',
        });
        expect(await gateway.getTransferRecipient(credentials, 'outra')).toBeNull();
    });

    it('a tarifa simulada entra no extrato como PAYMENT_FEE negativo', async () => {
        const gateway = new AsaasSimulatedGateway();
        const { lineId } = gateway.simulateFee({ value: 1.99, date: '2026-11-17' });
        const lines = await gateway.listStatement(
            credentials,
            new Date('2026-11-01T00:00:00Z'),
            new Date('2026-11-30T00:00:00Z'),
        );
        expect(lines).toEqual([
            expect.objectContaining({ id: lineId, type: 'PAYMENT_FEE', value: -1.99 }),
        ]);
    });
});
