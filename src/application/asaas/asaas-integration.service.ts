import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import {
    ASAAS_GATEWAY,
    type AsaasCredentials,
    type AsaasEnvironment,
    type AsaasMethod,
    type IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type AsaasIntegrationRecord,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import { BankConnectionHooks } from '@/application/banking/bank-connection-hooks.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import { BILLING_ACCOUNT_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

interface ConnectAsaasInput {
    apiKey: string;
    environment: AsaasEnvironment;
    methods: AsaasMethod[];
    chargeByDefault: boolean;
    cashAccountId: string;
}

export interface AsaasIntegrationView {
    id: string;
    environment: AsaasEnvironment;
    apiKeyLast4: string;
    methods: AsaasMethod[];
    chargeByDefault: boolean;
    cashAccountId: string;
    feeAccountId: string | null;
    status: AsaasIntegrationRecord['status'];
    webhookStatus: AsaasIntegrationRecord['webhookStatus'];
    /** Indica que o Asaas é simulado (somente desenvolvimento). */
    simulated: boolean;
    /** URL e token para colar no painel do Asaas; só existe logo depois de conectar com webhook manual. */
    webhook?: { url: string; token: string };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const contextOf = (companyId: string) => `${companyId}:asaas`;

/** Conexão da empresa com a própria conta Asaas: chave cifrada, webhook e meios aceitos. */
@Injectable()
export class AsaasIntegrationService {
    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly repository: IAsaasIntegrationRepository,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
        private readonly config: ConfigService<Env, true>,
        private readonly hooks: BankConnectionHooks,
    ) {}

    /**
     * Valida a chave, cifra, registra o webhook e grava a integração, substituindo a anterior.
     * @throws DomainError ASAAS_NOT_CONFIGURED, ASAAS_KEY_INVALID, ASAAS_ACCOUNT_INVALID
     */
    async connect(
        companyId: string,
        ownerEmail: string,
        input: ConnectAsaasInput,
    ): Promise<AsaasIntegrationView> {
        if (!this.cipher.configured())
            throw new DomainError(ErrorCode.ASAAS_NOT_CONFIGURED, 'Integração indisponível.');
        await this.assertAccount(companyId, input.cashAccountId, 'ASSET');
        const credentials: AsaasCredentials = {
            apiKey: input.apiKey.trim(),
            environment: input.environment,
        };
        try {
            await this.gateway.validate(credentials);
        } catch {
            throw new DomainError(ErrorCode.ASAAS_KEY_INVALID, 'Chave do Asaas inválida.');
        }
        const existing = await this.repository.find(companyId);
        await this.dropWebhook(companyId);
        const id = existing?.id ?? randomUUID();
        const webhook = await this.registerWebhook(credentials, id, ownerEmail);
        const saved = await this.repository.save({
            id,
            companyId,
            environment: input.environment,
            apiKeyCiphertext: this.cipher.encrypt(credentials.apiKey, contextOf(companyId)),
            apiKeyLast4: credentials.apiKey.slice(-4),
            webhookTokenHash: sha256(webhook.token),
            webhookId: webhook.webhookId,
            webhookStatus: webhook.webhookId ? 'OK' : 'MANUAL',
            methods: input.methods,
            chargeByDefault: input.chargeByDefault,
            cashAccountId: input.cashAccountId,
            feeAccountId: null,
            status: 'CONNECTED',
            connectedAt: new Date(),
            statementSyncedAt: null,
        });
        return this.view(saved, webhook.webhookId ? undefined : webhook);
    }

    async get(companyId: string): Promise<AsaasIntegrationView | null> {
        const row = await this.repository.find(companyId);
        return row && row.status !== 'DISCONNECTED' ? this.view(row) : null;
    }

    /** Integração pelo id (usada pelo processamento de eventos); `null` se não existe. */
    findIntegration(integrationId: string): Promise<AsaasIntegrationRecord | null> {
        return this.repository.findById(integrationId);
    }

    /** Registro interno da integração conectada (com a conta de caixa e os meios); nunca vai ao cliente. */
    async find(companyId: string): Promise<AsaasIntegrationRecord | null> {
        const row = await this.repository.find(companyId);
        return row && row.status !== 'DISCONNECTED' ? row : null;
    }

    /**
     * Altera a conexão; ao configurar uma nova conta de tarifas, avisa quem reprocessa as tarifas.
     * @throws DomainError ASAAS_NOT_CONNECTED, ASAAS_ACCOUNT_INVALID
     */
    async update(
        companyId: string,
        patch: Partial<Pick<ConnectAsaasInput, 'methods' | 'chargeByDefault' | 'cashAccountId'>> & {
            feeAccountId?: string | null;
        },
    ): Promise<AsaasIntegrationView> {
        const before = await this.require(companyId);
        if (patch.cashAccountId) await this.assertAccount(companyId, patch.cashAccountId, 'ASSET');
        if (patch.feeAccountId) await this.assertAccount(companyId, patch.feeAccountId, 'EXPENSE');
        const updated = await this.repository.update(companyId, patch);
        if (patch.feeAccountId && patch.feeAccountId !== before.feeAccountId)
            await this.hooks.feeAccountSet(companyId);
        return this.view(updated);
    }

    /** Confere a chave no Asaas e grava o resultado no status da integração. */
    async testConnection(companyId: string): Promise<AsaasIntegrationView> {
        const row = await this.require(companyId);
        let status: AsaasIntegrationRecord['status'] = 'CONNECTED';
        try {
            await this.gateway.validate(this.decrypt(row));
        } catch {
            status = 'ERROR';
        }
        return this.view(await this.repository.update(companyId, { status }));
    }

    /** Troca o token e registra o webhook de novo, removendo o anterior. */
    async reconnectWebhook(companyId: string, ownerEmail: string): Promise<AsaasIntegrationView> {
        const row = await this.require(companyId);
        const credentials = this.decrypt(row);
        await this.dropWebhook(companyId);
        const webhook = await this.registerWebhook(credentials, row.id, ownerEmail);
        const saved = await this.repository.update(companyId, {
            webhookTokenHash: sha256(webhook.token),
            webhookId: webhook.webhookId,
            webhookStatus: webhook.webhookId ? 'OK' : 'MANUAL',
        });
        return this.view(saved, webhook.webhookId ? undefined : webhook);
    }

    async disconnect(companyId: string): Promise<void> {
        await this.dropWebhook(companyId);
        await this.repository.remove(companyId);
    }

    /** Credenciais já decifradas; uso interno, nunca devolver ao cliente. */
    async credentials(companyId: string): Promise<AsaasCredentials> {
        return this.decrypt(await this.require(companyId));
    }

    private async require(companyId: string): Promise<AsaasIntegrationRecord> {
        const row = await this.repository.find(companyId);
        if (!row) throw new DomainError(ErrorCode.ASAAS_NOT_CONNECTED, 'Asaas não conectado.');
        return row;
    }

    private decrypt(row: AsaasIntegrationRecord): AsaasCredentials {
        return {
            apiKey: this.cipher.decrypt(row.apiKeyCiphertext, contextOf(row.companyId)),
            environment: row.environment,
        };
    }

    /** Confere que a conta é analítica, ativa, da natureza pedida e do plano da empresa. */
    private async assertAccount(
        companyId: string,
        accountId: string,
        nature: 'ASSET' | 'EXPENSE',
    ): Promise<void> {
        const [account] = await this.accounts.findRefsByIds(companyId, [accountId]);
        if (
            !account ||
            !account.isActive ||
            account.accountType !== 'ANALYTIC' ||
            account.nature !== nature
        )
            throw new DomainError(
                ErrorCode.ASAAS_ACCOUNT_INVALID,
                nature === 'ASSET'
                    ? 'Escolha uma conta analítica de ativo, ativa, do plano da empresa.'
                    : 'Escolha uma conta analítica de despesa, ativa, do plano da empresa.',
            );
    }

    private async dropWebhook(companyId: string): Promise<void> {
        const row = await this.repository.find(companyId);
        if (!row?.webhookId || row.status === 'DISCONNECTED') return;
        try {
            await this.gateway.removeWebhook(this.decrypt(row), row.webhookId);
        } catch {
            return;
        }
    }

    private async registerWebhook(
        credentials: AsaasCredentials,
        integrationId: string,
        email: string,
    ): Promise<{ token: string; url: string; webhookId: string | null }> {
        const token = randomBytes(32).toString('base64url');
        const base = this.config.get('API_PUBLIC_URL', { infer: true }) ?? '';
        const url = `${base.replace(/\/$/, '')}/public/integrations/asaas/webhook/${integrationId}`;
        if (!base) return { token, url, webhookId: null };
        try {
            const { id } = await this.gateway.registerWebhook(credentials, { url, token, email });
            return { token, url, webhookId: id };
        } catch {
            return { token, url, webhookId: null };
        }
    }

    private view(
        row: AsaasIntegrationRecord,
        webhook?: { url: string; token: string },
    ): AsaasIntegrationView {
        return {
            id: row.id,
            environment: row.environment,
            apiKeyLast4: row.apiKeyLast4,
            methods: row.methods,
            chargeByDefault: row.chargeByDefault,
            cashAccountId: row.cashAccountId,
            feeAccountId: row.feeAccountId,
            status: row.status,
            webhookStatus: row.webhookStatus,
            simulated: this.config.get('ASAAS_SIMULATED', { infer: true }),
            ...(webhook ? { webhook: { url: webhook.url, token: webhook.token } } : {}),
        };
    }
}
