import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IClock } from '@/domain/clock.js';
import { SystemClock } from '@/infrastructure/time/system-clock.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';
import type {
    AsaasBillingType,
    AsaasCredentials,
    AsaasCustomer,
    AsaasCustomerInput,
    AsaasPayment,
    AsaasPaymentInput,
    AsaasPaymentPatch,
    AsaasStatementLine,
    AsaasTransferRecipient,
    IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';

interface SimulatedPayment {
    interestValue?: number;
    fineValue?: number;
    discountValue?: number;
    billingType?: AsaasBillingType;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Asaas em memória para desenvolvimento: aceita qualquer chave e paga cobranças sob comando. */
@Injectable()
export class AsaasSimulatedGateway implements IAsaasGateway {
    private readonly payments = new Map<string, AsaasPayment>();
    private readonly customers = new Map<string, AsaasCustomer>();
    private readonly transfers = new Map<string, AsaasTransferRecipient>();
    private readonly transferLines: AsaasStatementLine[] = [];
    private readonly clock: IClock;

    constructor(@Optional() @Inject(CLOCK) clock?: IClock) {
        this.clock = clock ?? new SystemClock();
    }

    validate(credentials: AsaasCredentials) {
        if (!credentials.apiKey.trim()) return Promise.reject(new Error('Chave inválida.'));
        return Promise.resolve({ accountName: 'Conta de simulação' });
    }

    registerWebhook(
        _credentials: AsaasCredentials,
        _input: { url: string; token: string; email: string },
    ) {
        return Promise.resolve({ id: `simulated-${randomUUID()}` });
    }

    removeWebhook(_credentials: AsaasCredentials, _id: string) {
        return Promise.resolve();
    }

    createCustomer(_credentials: AsaasCredentials, input: AsaasCustomerInput) {
        const id = `cus_${randomUUID()}`;
        this.customers.set(id, { id, name: input.name, document: input.document });
        return Promise.resolve({ id });
    }

    getCustomer(_credentials: AsaasCredentials, id: string) {
        const customer = this.customers.get(id);
        if (!customer) return Promise.reject(new Error('Cliente não encontrado.'));
        return Promise.resolve(customer);
    }

    /** Registra uma saída por transferência, com o favorecido, e a põe no extrato. */
    simulateTransfer(input: {
        value: number;
        date: string;
        recipient: { name: string | null; document: string | null };
        operationType?: string;
    }): { transferId: string } {
        const transferId = randomUUID();
        this.transfers.set(transferId, {
            ...input.recipient,
            operationType: input.operationType ?? 'PIX',
        });
        this.transferLines.push({
            id: `ftn_${transferId}`,
            value: -Math.abs(input.value),
            type: 'TRANSFER',
            date: input.date,
            description: 'Transferência simulada',
            paymentId: null,
            transferId,
        });
        return { transferId };
    }

    /** Registra uma tarifa no extrato (valor negativo) e devolve o id da linha. */
    simulateFee(input: { value: number; date: string }): { lineId: string } {
        const lineId = `ftn_${randomUUID()}`;
        this.transferLines.push({
            id: lineId,
            value: -Math.abs(input.value),
            type: 'PAYMENT_FEE',
            date: input.date,
            description: 'Tarifa simulada',
            paymentId: null,
            transferId: null,
        });
        return { lineId };
    }

    /** Registra um estorno no extrato (valor negativo) e devolve o id da linha. */
    simulateRefund(input: { value: number; date: string }): { lineId: string } {
        const lineId = `ftn_${randomUUID()}`;
        this.transferLines.push({
            id: lineId,
            value: -Math.abs(input.value),
            type: 'PAYMENT_REFUND',
            date: input.date,
            description: 'Estorno simulado',
            paymentId: null,
            transferId: null,
        });
        return { lineId };
    }

    getTransferRecipient(_credentials: AsaasCredentials, transferId: string) {
        return Promise.resolve(this.transfers.get(transferId) ?? null);
    }

    /** Extrato com um recebimento por cobrança paga dentro da janela. */
    listStatement(_credentials: AsaasCredentials, since: Date, until: Date) {
        const from = since.toISOString().slice(0, 10);
        const to = until.toISOString().slice(0, 10);
        const lines: AsaasStatementLine[] = [...this.payments.values()]
            .filter(
                payment =>
                    payment.status === 'RECEIVED' &&
                    payment.paymentDate !== null &&
                    payment.paymentDate >= from &&
                    payment.paymentDate <= to,
            )
            .map(payment => ({
                id: `ftn_${payment.id}`,
                value: payment.value,
                type: 'PAYMENT_RECEIVED',
                date: payment.paymentDate ?? from,
                description: 'Cobrança recebida',
                paymentId: payment.id,
                transferId: null,
            }));
        const transfers = this.transferLines.filter(line => line.date >= from && line.date <= to);
        return Promise.resolve([...lines, ...transfers]);
    }

    createPayment(_credentials: AsaasCredentials, input: AsaasPaymentInput) {
        const id = `pay_${randomUUID()}`;
        const payment: AsaasPayment = {
            id,
            customerId: input.customerId,
            status: 'PENDING',
            billingType: input.billingType,
            originalValue: input.value,
            value: input.value,
            interestValue: 0,
            fineValue: 0,
            discountValue: 0,
            dueDate: input.dueDate,
            paymentDate: null,
            invoiceUrl: `http://localhost:3002/simulacao/asaas/${id}`,
            externalReference: input.externalReference,
        };
        this.payments.set(id, payment);
        return Promise.resolve(payment);
    }

    updatePayment(_credentials: AsaasCredentials, id: string, patch: AsaasPaymentPatch) {
        const payment = this.find(id);
        const updated: AsaasPayment = {
            ...payment,
            ...(patch.billingType ? { billingType: patch.billingType } : {}),
            ...(patch.dueDate ? { dueDate: patch.dueDate } : {}),
            ...(patch.value === undefined
                ? {}
                : { originalValue: patch.value, value: patch.value }),
        };
        this.payments.set(id, updated);
        return Promise.resolve(updated);
    }

    cancelPayment(_credentials: AsaasCredentials, id: string) {
        this.payments.set(id, { ...this.find(id), status: 'CANCELLED' });
        return Promise.resolve();
    }

    getPayment(_credentials: AsaasCredentials, id: string) {
        return Promise.resolve(this.find(id));
    }

    listOpenPayments(_credentials: AsaasCredentials, _since: Date) {
        return Promise.resolve(
            [...this.payments.values()].filter(
                payment => payment.status === 'PENDING' || payment.status === 'OVERDUE',
            ),
        );
    }

    /** Marca a cobrança como recebida, com encargos e meio opcionais. */
    simulatePayment(id: string, input: SimulatedPayment): AsaasPayment {
        const payment = this.find(id);
        if (payment.status === 'CANCELLED') throw new Error('A cobrança está cancelada.');
        const interestValue = input.interestValue ?? 0;
        const fineValue = input.fineValue ?? 0;
        const discountValue = input.discountValue ?? 0;
        const billingType =
            input.billingType ??
            (payment.billingType === 'UNDEFINED' ? 'PIX' : payment.billingType);
        const paid: AsaasPayment = {
            ...payment,
            status: 'RECEIVED',
            billingType,
            interestValue,
            fineValue,
            discountValue,
            value: round(payment.originalValue + interestValue + fineValue - discountValue),
            paymentDate: this.clock.today().toISOString().slice(0, 10),
        };
        this.payments.set(id, paid);
        return paid;
    }

    private find(id: string): AsaasPayment {
        const payment = this.payments.get(id);
        if (!payment) throw Object.assign(new Error('Cobrança não encontrada.'), { status: 404 });
        return payment;
    }
}
