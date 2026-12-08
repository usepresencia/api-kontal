import { readFileSync } from 'node:fs';
import { AsaasHttpGateway } from './asaas-http.gateway.js';

const sandbox = { apiKey: '$aact_hmlg_segredo', environment: 'SANDBOX' } as const;
const production = { apiKey: '$aact_prod_segredo', environment: 'PRODUCTION' } as const;
const payment = {
    id: 'pay_1',
    customer: 'cus_1',
    status: 'PENDING',
    billingType: 'UNDEFINED',
    value: 150,
    dueDate: '2026-11-20',
    invoiceUrl: 'https://www.asaas.com/i/1',
    externalReference: 'title-1',
    description: 'Mensalidade',
};

function reply(body: unknown, status = 200) {
    return Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
        }),
    );
}

function setup(...responses: Array<Promise<Response>>) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const queue = [...responses];
    const fetcher = vi.fn((url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init: init ?? {} });
        return queue.shift() ?? reply({});
    });
    return { gateway: new AsaasHttpGateway(fetcher as typeof fetch), calls };
}
const header = (call: { init: RequestInit }, name: string) =>
    (call.init.headers as Record<string, string>)[name];

describe('AsaasHttpGateway', () => {
    it('usa a URL do ambiente, o access_token e o User-Agent', async () => {
        const { gateway, calls } = setup(reply({ agency: '1', account: '2' }), reply({}));
        await gateway.validate(sandbox);
        await gateway.validate(production);
        expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/myAccount/accountNumber');
        expect(calls[1].url).toBe('https://api.asaas.com/v3/myAccount/accountNumber');
        expect(header(calls[0], 'access_token')).toBe(sandbox.apiKey);
        expect(header(calls[0], 'User-Agent')).toMatch(/^Kontal\//);
    });

    it('toda chamada tem prazo, para o Asaas lento não segurar quem chamou', async () => {
        const { gateway, calls } = setup(reply({ agency: '1', account: '2' }));
        await gateway.validate(sandbox);
        expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    });

    it('chave recusada vira erro sem ecoar a chave', async () => {
        const { gateway } = setup(reply({ errors: [{ description: 'Chave inválida' }] }, 401));
        const failure = await gateway.validate(sandbox).catch((error: Error) => error);
        expect(failure).toBeInstanceOf(Error);
        expect((failure as Error).message).not.toContain('segredo');
        expect((failure as Error).message).toMatch(/Asaas/);
    });

    it('cria o cliente com as notificações do Asaas desligadas', async () => {
        const { gateway, calls } = setup(reply({ id: 'cus_9' }));
        await expect(
            gateway.createCustomer(sandbox, {
                name: 'Ana',
                document: '12345678909',
                email: 'ana@example.test',
                phone: '11999999999',
                externalReference: 'party-1',
            }),
        ).resolves.toEqual({ id: 'cus_9' });
        expect(JSON.parse(String(calls[0].init.body))).toEqual({
            name: 'Ana',
            cpfCnpj: '12345678909',
            email: 'ana@example.test',
            mobilePhone: '11999999999',
            externalReference: 'party-1',
            notificationDisabled: true,
        });
    });

    it('cria a cobrança com o título como referência externa', async () => {
        const { gateway, calls } = setup(reply(payment));
        const created = await gateway.createPayment(sandbox, {
            customerId: 'cus_1',
            billingType: 'UNDEFINED',
            value: 150,
            dueDate: '2026-11-20',
            description: 'Mensalidade',
            externalReference: 'title-1',
        });
        expect(created).toMatchObject({ id: 'pay_1', customerId: 'cus_1' });
        expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/payments');
        expect(JSON.parse(String(calls[0].init.body))).toEqual({
            customer: 'cus_1',
            billingType: 'UNDEFINED',
            value: 150,
            dueDate: '2026-11-20',
            description: 'Mensalidade',
            externalReference: 'title-1',
        });
    });

    it('atualiza lendo a cobrança e reenviando meio, valor e vencimento juntos', async () => {
        const { gateway, calls } = setup(reply(payment), reply({ ...payment, billingType: 'PIX' }));
        const updated = await gateway.updatePayment(sandbox, 'pay_1', { billingType: 'PIX' });
        expect(updated.billingType).toBe('PIX');
        expect(calls[0].init.method).toBe('GET');
        expect(calls[1].init.method).toBe('PUT');
        expect(JSON.parse(String(calls[1].init.body))).toEqual({
            billingType: 'PIX',
            value: 150,
            dueDate: '2026-11-20',
        });
    });

    it('cancela com DELETE', async () => {
        const { gateway, calls } = setup(reply({ deleted: true, id: 'pay_1' }));
        await gateway.cancelPayment(sandbox, 'pay_1');
        expect(calls[0].init.method).toBe('DELETE');
        expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/payments/pay_1');
    });

    it('registra o webhook com o token, o e-mail e os eventos de cobrança', async () => {
        const { gateway, calls } = setup(reply({ id: 'wh_1' }));
        await expect(
            gateway.registerWebhook(sandbox, {
                url: 'https://api.kontal.test/hook',
                token: 'a'.repeat(40),
                email: 'dono@example.test',
            }),
        ).resolves.toEqual({ id: 'wh_1' });
        const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
        expect(body).toMatchObject({
            url: 'https://api.kontal.test/hook',
            email: 'dono@example.test',
            authToken: 'a'.repeat(40),
            enabled: true,
            interrupted: false,
            sendType: 'NON_SEQUENTIALLY',
        });
        expect(body.events).toEqual(
            expect.arrayContaining(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_DELETED']),
        );
    });

    it('lista as cobranças em aberto paginando até o fim', async () => {
        const { gateway, calls } = setup(
            reply({ hasMore: true, data: [payment] }),
            reply({ hasMore: false, data: [{ ...payment, id: 'pay_2' }] }),
            reply({ hasMore: false, data: [] }),
            reply({ hasMore: false, data: [] }),
        );
        const list = await gateway.listOpenPayments(sandbox, new Date('2026-11-01T00:00:00Z'));
        expect(list.map(item => item.id)).toEqual(['pay_1', 'pay_2']);
        expect(calls[0].url).toContain('status=PENDING');
        expect(calls[0].url).toContain('dateCreated%5Bge%5D=2026-11-01');
    });
});

describe('AsaasHttpGateway: extrato e clientes', () => {
    const line = (id: string) => ({
        id,
        value: 5,
        type: 'PAYMENT_RECEIVED',
        date: '2026-11-17',
        description: null,
        paymentId: 'pay_1',
    });

    it('listStatement pagina o extrato com a janela de datas', async () => {
        const { gateway, calls } = setup(
            reply({ hasMore: true, data: [line('ftn_1')] }),
            reply({ hasMore: false, data: [line('ftn_2')] }),
        );
        const lines = await gateway.listStatement(
            sandbox,
            new Date('2026-11-01T00:00:00Z'),
            new Date('2026-11-30T00:00:00Z'),
        );
        expect(lines.map(item => item.id)).toEqual(['ftn_1', 'ftn_2']);
        expect(lines[0]).toMatchObject({ description: '', transferId: null, paymentId: 'pay_1' });
        expect(calls[0].url).toContain('/financialTransactions?');
        expect(calls[0].url).toContain('startDate=2026-11-01');
        expect(calls[0].url).toContain('endDate=2026-11-30');
        expect(calls[1].url).toContain('offset=100');
    });

    it('getCustomer devolve nome e documento só com dígitos', async () => {
        const { gateway, calls } = setup(
            reply({ id: 'cus_1', name: 'Maria Exemplo', cpfCnpj: '529.982.247-25' }),
        );
        expect(await gateway.getCustomer(sandbox, 'cus_1')).toEqual({
            id: 'cus_1',
            name: 'Maria Exemplo',
            document: '52998224725',
        });
        expect(calls[0].url).toMatch(/\/customers\/cus_1$/);
    });

    it('getCustomer sem documento devolve null', async () => {
        const { gateway } = setup(reply({ id: 'cus_1', name: 'Maria', cpfCnpj: null }));
        expect((await gateway.getCustomer(sandbox, 'cus_1')).document).toBeNull();
    });

    describe('getTransferRecipient', () => {
        const fixture = (name: string) =>
            JSON.parse(readFileSync(`test/fixtures/asaas/${name}`, 'utf8')) as unknown;

        it('CNPJ completo vira só dígitos, com nome e meio', async () => {
            const { gateway, calls } = setup(reply(fixture('transfer-out-cnpj.json')));
            expect(await gateway.getTransferRecipient(sandbox, 'tr_1')).toEqual({
                name: 'Empresa Exemplo Ltda',
                document: '11222333000181',
                operationType: 'PIX',
            });
            expect(calls[0].url).toMatch(/\/transfers\/tr_1$/);
        });

        it('CPF mascarado devolve documento nulo', async () => {
            const { gateway } = setup(reply(fixture('transfer-out-masked-cpf.json')));
            expect((await gateway.getTransferRecipient(sandbox, 'tr_1'))?.document).toBeNull();
        });

        it('transferência inexistente devolve null e outro erro propaga', async () => {
            const missing = setup(reply({ errors: [{ description: 'Não encontrada' }] }, 404));
            expect(await missing.gateway.getTransferRecipient(sandbox, 'x')).toBeNull();
            const broken = setup(reply({ errors: [{ description: 'Falha' }] }, 500));
            await expect(broken.gateway.getTransferRecipient(sandbox, 'x')).rejects.toThrow();
        });
    });
});
