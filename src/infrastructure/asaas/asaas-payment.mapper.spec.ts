import { mapAsaasPayment } from './asaas-payment.mapper.js';

const raw = {
    id: 'pay_1',
    customer: 'cus_1',
    status: 'RECEIVED',
    billingType: 'PIX',
    value: 1032.5,
    originalValue: 1000,
    interestValue: 32.5,
    dueDate: '2026-11-10',
    paymentDate: '2026-11-14',
    invoiceUrl: 'https://www.asaas.com/i/abc',
    externalReference: 'title-1',
    netValue: 1030,
};

describe('mapAsaasPayment', () => {
    it('usa o valor original e soma juros e multa em interestValue', () => {
        expect(mapAsaasPayment(raw)).toEqual({
            id: 'pay_1',
            customerId: 'cus_1',
            status: 'RECEIVED',
            billingType: 'PIX',
            originalValue: 1000,
            value: 1032.5,
            interestValue: 32.5,
            fineValue: 0,
            discountValue: 0,
            dueDate: '2026-11-10',
            paymentDate: '2026-11-14',
            invoiceUrl: 'https://www.asaas.com/i/abc',
            externalReference: 'title-1',
        });
    });

    it('sem originalValue o valor da cobrança é o original e não há encargos', () => {
        const { originalValue: _o, interestValue: _i, ...onTime } = raw;
        expect(mapAsaasPayment(onTime)).toMatchObject({
            originalValue: 1032.5,
            value: 1032.5,
            interestValue: 0,
        });
    });

    it.each([
        ['CREDIT_CARD', 'CREDIT_CARD'],
        ['BOLETO', 'BOLETO'],
        ['UNDEFINED', 'UNDEFINED'],
        ['DEBIT_CARD', 'UNDEFINED'],
        ['TRANSFER', 'UNDEFINED'],
    ])('traduz o meio %s para %s', (billingType, expected) => {
        expect(mapAsaasPayment({ ...raw, billingType }).billingType).toBe(expected);
    });

    it.each(['RECEIVED_IN_CASH', 'REFUND_REQUESTED', 'CHARGEBACK_REQUESTED'])(
        'status %s vira OTHER e nunca dá baixa',
        status => {
            expect(mapAsaasPayment({ ...raw, status }).status).toBe('OTHER');
        },
    );

    it('rejeita resposta sem id ou valor', () => {
        expect(() => mapAsaasPayment({ ...raw, id: undefined })).toThrow();
        expect(() => mapAsaasPayment({ ...raw, value: 'x' })).toThrow();
    });
});

describe('data do pagamento', () => {
    const base = {
        id: 'pay_1',
        customer: 'cus_1',
        status: 'CONFIRMED',
        billingType: 'CREDIT_CARD',
        value: 100,
        dueDate: '2026-11-10',
        invoiceUrl: 'x',
    };

    it('usa a data em que o cliente pagou quando o Asaas ainda não liquidou', () => {
        expect(
            mapAsaasPayment({ ...base, clientPaymentDate: '2026-11-12', paymentDate: null })
                .paymentDate,
        ).toBe('2026-11-12');
    });

    it('prefere a data de liquidação quando existe', () => {
        expect(
            mapAsaasPayment({ ...base, clientPaymentDate: '2026-11-12', paymentDate: '2026-11-14' })
                .paymentDate,
        ).toBe('2026-11-14');
    });

    it('cai na data de confirmação do cartão', () => {
        expect(mapAsaasPayment({ ...base, confirmedDate: '2026-11-13' }).paymentDate).toBe(
            '2026-11-13',
        );
    });
});
