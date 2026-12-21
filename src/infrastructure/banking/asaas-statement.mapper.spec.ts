import { readFileSync } from 'node:fs';
import type { AsaasStatementLine } from '@/domain/asaas/asaas-gateway.port.js';
import { mapAsaasStatementLine } from '@/infrastructure/asaas/asaas-statement-line.mapper.js';
import { mapStatementLine } from './asaas-statement.mapper.js';

const fixture = JSON.parse(
    readFileSync('test/fixtures/asaas/financial-transactions.json', 'utf8'),
) as { data: unknown[] };
const lines = fixture.data.map(mapAsaasStatementLine);
const received = lines.find(line => line.type === 'PAYMENT_RECEIVED' && line.value === 5)!;
const fee = lines.find(line => line.type === 'PAYMENT_FEE')!;

const line = (patch: Partial<AsaasStatementLine>): AsaasStatementLine => ({
    id: 'ftn_9',
    value: 10.1,
    type: 'PAYMENT_RECEIVED',
    date: '2026-11-17',
    description: '',
    paymentId: null,
    transferId: null,
    ...patch,
});

describe('mapStatementLine', () => {
    it('recebimento PIX vira entrada de cobrança com o pagador e o meio informados', () => {
        const movement = mapStatementLine(
            received,
            { name: 'Maria Exemplo', document: '52998224725' },
            'PIX',
        );
        expect(movement).toMatchObject({
            direction: 'IN',
            kind: 'PAYMENT',
            method: 'PIX',
            amount: 500,
            externalPaymentId: received.paymentId,
            externalId: `${received.paymentId}:received`,
            occurredAt: new Date('2026-11-17T00:00:00Z'),
            counterparty: { name: 'Maria Exemplo', document: '52998224725' },
        });
    });

    it('sem pagador nem meio, a contraparte e o meio ficam vazios', () => {
        const movement = mapStatementLine(received);
        expect(movement.counterparty).toEqual({ name: null, document: null });
        expect(movement.method).toBeNull();
    });

    it('tarifa vira saída do tipo FEE, com o id da linha', () => {
        const movement = mapStatementLine(fee);
        expect(movement).toMatchObject({ direction: 'OUT', kind: 'FEE', amount: 199 });
        expect(movement.externalId).toBe(fee.id);
    });

    it('transferência de saída vira pagamento a terceiro e a de entrada vira TRANSFER', () => {
        const out = mapStatementLine(line({ type: 'TRANSFER', value: -50, transferId: 't1' }));
        expect(out).toMatchObject({ direction: 'OUT', kind: 'PAYMENT', amount: 5000 });
        expect(out.externalId).toBe('ftn_9');
        expect(mapStatementLine(line({ type: 'TRANSFER', value: 50 }))).toMatchObject({
            direction: 'IN',
            kind: 'TRANSFER',
        });
    });

    it('saída da fixture da sandbox vira pagamento OUT com o id da linha', () => {
        const transfer = lines.find(item => item.type === 'TRANSFER')!;
        expect(mapStatementLine(transfer)).toMatchObject({
            direction: 'OUT',
            kind: 'PAYMENT',
            amount: 600,
            externalId: transfer.id,
        });
    });

    it('as tarifas da conta real e o desconto delas viram FEE', () => {
        for (const type of [
            'INVOICE_FEE',
            'PAYMENT_MESSAGING_NOTIFICATION_FEE',
            'INSTANT_TEXT_MESSAGE_FEE',
        ])
            expect(mapStatementLine(line({ type, value: -0.5 })).kind).toBe('FEE');
        expect(
            mapStatementLine(line({ type: 'PROMOTIONAL_CODE_CREDIT', value: 1.99 })),
        ).toMatchObject({ direction: 'IN', kind: 'FEE', amount: 199 });
    });

    it('tarifa de transferência vira FEE e débito PIX e boleto viram pagamento', () => {
        expect(mapStatementLine(line({ type: 'TRANSFER_FEE', value: -3.5 })).kind).toBe('FEE');
        expect(mapStatementLine(line({ type: 'PIX_TRANSACTION_DEBIT', value: -9 })).kind).toBe(
            'PAYMENT',
        );
        expect(mapStatementLine(line({ type: 'BILL_PAYMENT', value: -9 })).kind).toBe('PAYMENT');
    });

    it('estorno vira REFUND e tipo desconhecido vira OTHER', () => {
        expect(mapStatementLine(line({ type: 'PAYMENT_REFUND', value: -5 })).kind).toBe('REFUND');
        expect(mapStatementLine(line({ type: 'ALGO_NOVO' })).kind).toBe('OTHER');
    });

    it('converte reais em centavos sem erro de ponto flutuante', () => {
        expect(mapStatementLine(line({ value: 10.1 })).amount).toBe(1010);
        expect(mapStatementLine(line({ value: 0.29 })).amount).toBe(29);
        expect(mapStatementLine(line({ value: 1234.56 })).amount).toBe(123456);
        expect(mapStatementLine(line({ value: 1.15 })).amount).toBe(115);
        expect(mapStatementLine(line({ value: -4.35 })).amount).toBe(435);
    });
});
