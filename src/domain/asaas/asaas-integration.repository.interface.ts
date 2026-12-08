import type { AsaasEnvironment, AsaasMethod } from './asaas-gateway.port.js';

export const ASAAS_INTEGRATION_REPOSITORY = Symbol('IAsaasIntegrationRepository');

type WebhookStatus = 'OK' | 'MANUAL' | 'ERROR';
type IntegrationStatus = 'CONNECTED' | 'ERROR' | 'DISCONNECTED';

export interface AsaasIntegrationRecord {
    id: string;
    companyId: string;
    environment: AsaasEnvironment;
    apiKeyCiphertext: string;
    apiKeyLast4: string;
    webhookTokenHash: string;
    webhookId: string | null;
    webhookStatus: WebhookStatus;
    methods: AsaasMethod[];
    chargeByDefault: boolean;
    cashAccountId: string;
    /** Conta de despesa onde as tarifas do banco são lançadas; null enquanto não configurada. */
    feeAccountId: string | null;
    status: IntegrationStatus;
    /** Momento da última conexão; clientes do Asaas criados antes dele são de outra chave. */
    connectedAt: Date;
    /** Até quando o extrato do banco foi lido; null enquanto não houve a primeira leitura. */
    statementSyncedAt: Date | null;
}

export type AsaasIntegrationPatch = Partial<
    Pick<
        AsaasIntegrationRecord,
        | 'methods'
        | 'chargeByDefault'
        | 'cashAccountId'
        | 'feeAccountId'
        | 'webhookTokenHash'
        | 'webhookId'
        | 'webhookStatus'
        | 'status'
    >
>;

export interface IAsaasIntegrationRepository {
    find(companyId: string): Promise<AsaasIntegrationRecord | null>;
    findById(id: string): Promise<AsaasIntegrationRecord | null>;
    /** Integrações conectadas de empresas ativas, para a reconciliação periódica. */
    listConnected(): Promise<AsaasIntegrationRecord[]>;
    /** Cria a integração da empresa ou substitui a existente, mantendo uma só por empresa. */
    save(record: AsaasIntegrationRecord): Promise<AsaasIntegrationRecord>;
    update(companyId: string, patch: AsaasIntegrationPatch): Promise<AsaasIntegrationRecord>;
    /** Avança o cursor da leitura do extrato. */
    markStatementSynced(id: string, syncedAt: Date): Promise<void>;
    /** Desconecta; se a empresa já tem cobranças, mantém a linha como DISCONNECTED sem a chave. */
    remove(companyId: string): Promise<void>;
}
