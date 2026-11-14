import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IClock } from '@/domain/clock.js';
import { SystemClock } from '@/infrastructure/time/system-clock.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';
import type {
    AsaasBillingType,
    AsaasCredentials,
    AsaasCustomerInput,
    AsaasPayment,
    AsaasPaymentInput,
    AsaasPaymentPatch,
    IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';

export interface SimulatedPayment {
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

    createCustomer(_credentials: AsaasCredentials, _input: AsaasCustomerInput) {
        return Promise.resolve({ id: `cus_${randomUUID()}` });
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
        if (!payment) throw new Error('Cobrança não encontrada.');
        return payment;
    }
}
