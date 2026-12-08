import type {
    AsaasCredentials,
    AsaasCustomer,
    AsaasCustomerInput,
    AsaasPayment,
    AsaasPaymentInput,
    AsaasPaymentPatch,
    AsaasStatementLine,
    IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import { mapAsaasCustomer } from './asaas-customer.mapper.js';
import { mapAsaasPayment } from './asaas-payment.mapper.js';
import { mapAsaasTransferRecipient } from './asaas-transfer.mapper.js';
import { mapAsaasStatementLine } from './asaas-statement-line.mapper.js';

const BASE_URL = {
    SANDBOX: 'https://api-sandbox.asaas.com/v3',
    PRODUCTION: 'https://api.asaas.com/v3',
} as const;
const WEBHOOK_EVENTS = [
    'PAYMENT_CREATED',
    'PAYMENT_UPDATED',
    'PAYMENT_CONFIRMED',
    'PAYMENT_RECEIVED',
    'PAYMENT_OVERDUE',
    'PAYMENT_DELETED',
    'PAYMENT_REFUNDED',
];
const OPEN_STATUSES = ['PENDING', 'OVERDUE'] as const;
const PAGE_SIZE = 100;
/** Prazo de cada chamada ao Asaas: um Asaas lento não pode segurar a tela nem a fila. */
const REQUEST_TIMEOUT_MS = 10_000;

/** Erro de uma chamada ao Asaas; a mensagem nunca contém a chave. */
class AsaasApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = 'AsaasApiError';
    }
}

/** Cliente HTTP da API v3 do Asaas; cada chamada leva as credenciais da empresa. */
export class AsaasHttpGateway implements IAsaasGateway {
    constructor(private readonly fetcher: typeof fetch = fetch) {}

    async validate(credentials: AsaasCredentials) {
        await this.request(credentials, 'GET', '/myAccount/accountNumber');
        return { accountName: 'Conta Asaas' };
    }

    async registerWebhook(
        credentials: AsaasCredentials,
        input: { url: string; token: string; email: string },
    ) {
        const created = (await this.request(credentials, 'POST', '/webhooks', {
            name: 'Kontal',
            url: input.url,
            email: input.email,
            enabled: true,
            interrupted: false,
            sendType: 'NON_SEQUENTIALLY',
            authToken: input.token,
            events: WEBHOOK_EVENTS,
        })) as { id: string };
        return { id: created.id };
    }

    async removeWebhook(credentials: AsaasCredentials, id: string) {
        await this.request(credentials, 'DELETE', `/webhooks/${encodeURIComponent(id)}`);
    }

    async createCustomer(credentials: AsaasCredentials, input: AsaasCustomerInput) {
        const created = (await this.request(credentials, 'POST', '/customers', {
            name: input.name,
            cpfCnpj: input.document,
            email: input.email,
            mobilePhone: input.phone,
            externalReference: input.externalReference,
            notificationDisabled: true,
        })) as { id: string };
        return { id: created.id };
    }

    async createPayment(credentials: AsaasCredentials, input: AsaasPaymentInput) {
        return mapAsaasPayment(
            await this.request(credentials, 'POST', '/payments', {
                customer: input.customerId,
                billingType: input.billingType,
                value: input.value,
                dueDate: input.dueDate,
                description: input.description,
                externalReference: input.externalReference,
            }),
        );
    }

    /** O Asaas exige meio, valor e vencimento juntos; os que faltam vêm da cobrança atual. */
    async updatePayment(credentials: AsaasCredentials, id: string, patch: AsaasPaymentPatch) {
        const current = await this.getPayment(credentials, id);
        return mapAsaasPayment(
            await this.request(credentials, 'PUT', `/payments/${encodeURIComponent(id)}`, {
                billingType: patch.billingType ?? current.billingType,
                value: patch.value ?? current.originalValue,
                dueDate: patch.dueDate ?? current.dueDate,
            }),
        );
    }

    async cancelPayment(credentials: AsaasCredentials, id: string) {
        await this.request(credentials, 'DELETE', `/payments/${encodeURIComponent(id)}`);
    }

    async getPayment(credentials: AsaasCredentials, id: string) {
        return mapAsaasPayment(
            await this.request(credentials, 'GET', `/payments/${encodeURIComponent(id)}`),
        );
    }

    async listOpenPayments(credentials: AsaasCredentials, since: Date) {
        const found: AsaasPayment[] = [];
        for (const status of OPEN_STATUSES) {
            for (let offset = 0; ; offset += PAGE_SIZE) {
                const query = new URLSearchParams({
                    status,
                    limit: String(PAGE_SIZE),
                    offset: String(offset),
                    'dateCreated[ge]': since.toISOString().slice(0, 10),
                });
                const page = (await this.request(
                    credentials,
                    'GET',
                    `/payments?${query.toString()}`,
                )) as { hasMore?: boolean; data?: unknown[] };
                found.push(...(page.data ?? []).map(mapAsaasPayment));
                if (!page.hasMore) break;
            }
        }
        return found;
    }

    async listStatement(credentials: AsaasCredentials, since: Date, until: Date) {
        const found: AsaasStatementLine[] = [];
        for (let offset = 0; ; offset += PAGE_SIZE) {
            const query = new URLSearchParams({
                startDate: since.toISOString().slice(0, 10),
                endDate: until.toISOString().slice(0, 10),
                limit: String(PAGE_SIZE),
                offset: String(offset),
            });
            const page = (await this.request(
                credentials,
                'GET',
                `/financialTransactions?${query.toString()}`,
            )) as { hasMore?: boolean; data?: unknown[] };
            found.push(...(page.data ?? []).map(mapAsaasStatementLine));
            if (!page.hasMore) break;
        }
        return found;
    }

    async getCustomer(credentials: AsaasCredentials, id: string): Promise<AsaasCustomer> {
        return mapAsaasCustomer(
            await this.request(credentials, 'GET', `/customers/${encodeURIComponent(id)}`),
        );
    }

    async getTransferRecipient(credentials: AsaasCredentials, transferId: string) {
        try {
            return mapAsaasTransferRecipient(
                await this.request(
                    credentials,
                    'GET',
                    `/transfers/${encodeURIComponent(transferId)}`,
                ),
            );
        } catch (error) {
            if (error instanceof AsaasApiError && error.status === 404) return null;
            throw error;
        }
    }

    private async request(
        credentials: AsaasCredentials,
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        path: string,
        body?: unknown,
    ): Promise<unknown> {
        const response = await this.fetcher(`${BASE_URL[credentials.environment]}${path}`, {
            method,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            headers: {
                access_token: credentials.apiKey,
                'User-Agent': 'Kontal/1.0',
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const data = (await response.json().catch(() => ({}))) as {
            errors?: Array<{ description?: string }>;
        };
        if (response.ok) return data;
        if (response.status === 401) throw new AsaasApiError(401, 'Asaas: chave de API inválida.');
        throw new AsaasApiError(
            response.status,
            `Asaas: ${data.errors?.[0]?.description ?? `erro ${response.status}`}`,
        );
    }
}
