import type { AsaasPayment } from './asaas-gateway.port.js';
import { toSettlement } from './asaas-settlement.js';

const payment = (overrides: Partial<AsaasPayment> = {}): AsaasPayment => ({
    id: 'pay_1',
    customerId: 'cus_1',
    status: 'RECEIVED',
    billingType: 'PIX',
    originalValue: 1000,
    value: 1032.5,
    interestValue: 12.5,
    fineValue: 20,
    discountValue: 0,
    dueDate: '2026-11-10',
    paymentDate: '2026-11-14',
    invoiceUrl: 'https://sandbox.asaas.com/i/1',
    externalReference: 'title-1',
    ...overrides,
});

describe('toSettlement', () => {
    it('separa principal, juros e multa em centavos e usa a data do pagamento', () => {
        expect(toSettlement(payment())).toEqual({
            principal: 100000,
            interest: 1250,
            fine: 2000,
            discount: 0,
            paidAt: new Date('2026-11-14T00:00:00.000Z'),
            method: 'PIX',
        });
    });

    it.each([
        ['PIX', 'PIX'],
        ['BOLETO', 'BOLETO'],
        ['CREDIT_CARD', 'CREDIT'],
    ] as const)('traduz o meio %s para %s', (billingType, method) => {
        expect(toSettlement(payment({ billingType })).method).toBe(method);
    });

    it('lança quando o pagamento ainda não tem data', () => {
        expect(() => toSettlement(payment({ paymentDate: null }))).toThrow('sem data');
    });

    it('lança quando o meio ainda não foi definido', () => {
        expect(() => toSettlement(payment({ billingType: 'UNDEFINED' }))).toThrow('meio');
    });

    it('arredonda valores com ponto flutuante para o centavo', () => {
        expect(toSettlement(payment({ originalValue: 0.1 + 0.2 })).principal).toBe(30);
    });
});
