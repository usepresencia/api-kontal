export type WhatsAppMessageDirection = 'INBOUND' | 'OUTBOUND';
export type WhatsAppMessageKind = 'TEXT' | 'TEMPLATE' | 'OTHER';

export interface WhatsAppMessage {
    id: string;
    direction: WhatsAppMessageDirection;
    kind: WhatsAppMessageKind;
    body: string;
    sentAt: Date;
}

export interface NewWhatsAppMessage {
    companyId: string;
    connectionId: string;
    contactPhone: string;
    direction: WhatsAppMessageDirection;
    kind: WhatsAppMessageKind;
    body: string;
    providerMessageId?: string | null;
    sentAt: Date;
}

export interface IWhatsAppMessageRepository {
    /** Grava a mensagem; uma mensagem com o mesmo id do provedor é ignorada. */
    record(message: NewWhatsAppMessage): Promise<void>;
    /** Últimas mensagens trocadas com o contato, da mais antiga para a mais recente. */
    conversation(
        companyId: string,
        connectionId: string,
        contactPhone: string,
        limit: number,
    ): Promise<WhatsAppMessage[]>;
}
export const WHATSAPP_MESSAGE_REPOSITORY = Symbol('IWhatsAppMessageRepository');
