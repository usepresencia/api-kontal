export const ASAAS_WEBHOOK_EVENT_REPOSITORY = Symbol('IAsaasWebhookEventRepository');

export interface AsaasWebhookEventRecord {
    id: string;
    integrationId: string;
    eventId: string;
    type: string;
    asaasPaymentId: string;
    attempts: number;
    processedAt: Date | null;
}

export interface IAsaasWebhookEventRepository {
    /** Grava o evento; devolve `null` se o mesmo evento da integração já foi recebido. */
    record(
        integrationId: string,
        event: { eventId: string; type: string; asaasPaymentId: string },
    ): Promise<AsaasWebhookEventRecord | null>;
    findById(id: string): Promise<AsaasWebhookEventRecord | null>;
    /** Eventos ainda não processados e com tentativas sobrando, do mais antigo ao mais novo. */
    pending(maxAttempts: number, limit: number): Promise<AsaasWebhookEventRecord[]>;
    startAttempt(id: string): Promise<void>;
    markProcessed(id: string): Promise<void>;
}
