export const ASAAS_GATEWAY = Symbol('IAsaasGateway');

export type AsaasEnvironment = 'SANDBOX' | 'PRODUCTION';
export type AsaasMethod = 'PIX' | 'BOLETO' | 'CREDIT_CARD';
export type AsaasBillingType = AsaasMethod | 'UNDEFINED';
export type AsaasPaymentStatus =
    'PENDING' | 'CONFIRMED' | 'RECEIVED' | 'OVERDUE' | 'CANCELLED' | 'REFUNDED';

export interface AsaasCredentials {
    apiKey: string;
    environment: AsaasEnvironment;
}

/** Cobrança do Asaas; valores em reais. */
export interface AsaasPayment {
    id: string;
    customerId: string;
    status: AsaasPaymentStatus;
    billingType: AsaasBillingType;
    originalValue: number;
    value: number;
    interestValue: number;
    fineValue: number;
    discountValue: number;
    dueDate: string;
    paymentDate: string | null;
    invoiceUrl: string;
    externalReference: string | null;
}

export interface AsaasCustomerInput {
    name: string;
    document: string;
    email: string;
    phone: string;
    externalReference: string;
}

export interface AsaasPaymentInput {
    customerId: string;
    billingType: AsaasBillingType;
    value: number;
    dueDate: string;
    description: string;
    externalReference: string;
}

export interface AsaasPaymentPatch {
    billingType?: AsaasBillingType;
    value?: number;
    dueDate?: string;
}

/** Porta do Asaas; as credenciais seguem em cada chamada porque cada empresa tem a sua conta. */
export interface IAsaasGateway {
    validate(credentials: AsaasCredentials): Promise<{ accountName: string }>;
    registerWebhook(
        credentials: AsaasCredentials,
        input: { url: string; token: string; email: string },
    ): Promise<{ id: string }>;
    removeWebhook(credentials: AsaasCredentials, id: string): Promise<void>;
    createCustomer(
        credentials: AsaasCredentials,
        input: AsaasCustomerInput,
    ): Promise<{ id: string }>;
    createPayment(credentials: AsaasCredentials, input: AsaasPaymentInput): Promise<AsaasPayment>;
    updatePayment(
        credentials: AsaasCredentials,
        id: string,
        patch: AsaasPaymentPatch,
    ): Promise<AsaasPayment>;
    cancelPayment(credentials: AsaasCredentials, id: string): Promise<void>;
    getPayment(credentials: AsaasCredentials, id: string): Promise<AsaasPayment>;
    listOpenPayments(credentials: AsaasCredentials, since: Date): Promise<AsaasPayment[]>;
}
