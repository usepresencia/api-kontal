import type { MessageTemplate, EvolutionTemplateMessage } from './whatsapp-template.js';
export type WhatsAppProvider = 'EVOLUTION' | 'META';
export type WhatsAppStatus = 'PENDING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
export interface WhatsAppConnection {
    id: string;
    companyId: string;
    provider: WhatsAppProvider;
    status: WhatsAppStatus;
    instanceName: string | null;
    phoneNumberId: string | null;
    wabaId: string | null;
    phoneNumber: string | null;
    displayName: string | null;
    tokenCiphertext: string | null;
    pinCiphertext: string | null;
    canSend: boolean;
    blockers: unknown;
    qualityRating: string | null;
    checkedAt: Date | null;
    createdAt: Date;
}
export type WhatsAppUpdate = Partial<
    Pick<
        WhatsAppConnection,
        | 'status'
        | 'phoneNumberId'
        | 'wabaId'
        | 'phoneNumber'
        | 'displayName'
        | 'tokenCiphertext'
        | 'pinCiphertext'
        | 'canSend'
        | 'blockers'
        | 'qualityRating'
        | 'checkedAt'
    >
>;
export interface IWhatsAppRepository {
    lastInboundAt(companyId: string, connectionId: string, recipient: string): Promise<Date | null>;
    recordInbound(
        companyId: string,
        connectionId: string,
        recipient: string,
        at: Date,
    ): Promise<void>;
    find(companyId: string): Promise<WhatsAppConnection | null>;
    findById(id: string): Promise<WhatsAppConnection | null>;
    findMeta(phoneId: string, wabaId: string): Promise<WhatsAppConnection | null>;
    reserve(companyId: string, provider: WhatsAppProvider): Promise<WhatsAppConnection>;
    claim(companyId: string, id: string): Promise<void>;
    release(companyId: string, id: string): Promise<void>;
    update(companyId: string, id: string, data: WhatsAppUpdate): Promise<WhatsAppConnection>;
    remove(companyId: string, id: string): Promise<void>;
    setAuthorization(
        companyId: string,
        id: string,
        userId: string,
        hash: string,
        expiresAt: Date,
    ): Promise<void>;
    consumeAuthorization(
        companyId: string,
        id: string,
        userId: string,
        hash: string,
    ): Promise<void>;
}
export const WHATSAPP_REPOSITORY = Symbol('IWhatsAppRepository');

export interface IEvolutionClient {
    configured(): boolean;
    create(instance: string, callbackUrl: string, callbackSecret: string): Promise<string>;
    qr(instance: string): Promise<string>;
    setWebhook(instance: string, callbackUrl: string, callbackSecret: string): Promise<void>;
    state(
        instance: string,
    ): Promise<{ connected: boolean; phone: string | null; name: string | null }>;
    disconnect(instance: string): Promise<void>;
    send(instance: string, phone: string, text: string): Promise<void>;
    sendTemplate(instance: string, phone: string, message: EvolutionTemplateMessage): Promise<void>;
    sendButtons(
        instance: string,
        phone: string,
        text: string,
        button: { id: string; title: string },
    ): Promise<void>;
}
export const EVOLUTION_CLIENT = Symbol('IEvolutionClient');
export interface MetaIdentity {
    token: string;
    phoneId: string;
    wabaId: string;
    phone: string;
    name: string | null;
}
export interface MetaHealth {
    connected: boolean;
    canSend: boolean;
    blockers: string[];
    qualityRating: string | null;
}
export interface IMetaClient {
    templates(wabaId: string, token: string): Promise<MessageTemplate[]>;
    createTemplate(
        wabaId: string,
        token: string,
        name: string,
        language: string,
        category: string,
        components: Record<string, unknown>[],
    ): Promise<{ id: string; status: string }>;
    updateTemplate(
        id: string,
        token: string,
        category: string,
        components: Record<string, unknown>[],
    ): Promise<void>;
    deleteTemplate(wabaId: string, token: string, id: string, name: string): Promise<void>;
    uploadTemplateMedia(token: string, bytes: Uint8Array, mime: string): Promise<string>;

    sendText(phoneId: string, token: string, phone: string, text: string): Promise<boolean>;
    /** Mensagem com um botão de resposta, válida dentro da janela de 24 horas. */
    sendInteractiveButtons(
        phoneId: string,
        token: string,
        phone: string,
        text: string,
        button: { id: string; title: string },
    ): Promise<boolean>;
    configured(): boolean;
    identify(code: string, phoneId: string, wabaId: string): Promise<MetaIdentity>;
    activate(identity: MetaIdentity, pin: string): Promise<MetaHealth>;
    health(phoneId: string, token: string): Promise<MetaHealth>;
    send(
        phoneId: string,
        token: string,
        phone: string,
        template: string,
        language: string,
        parameters: string[],
        buttonPayloads?: string[],
        urlButtons?: { index: number; text: string }[],
    ): Promise<void>;
}
export const META_CLIENT = Symbol('IMetaClient');
export interface IWhatsAppRouter {
    claim(connectionId: string, companyId: string, phoneId: string, wabaId: string): Promise<void>;
    release(connectionId: string, phoneId: string): Promise<void>;
}
export const WHATSAPP_ROUTER = Symbol('IWhatsAppRouter');

export function normalizeWhatsAppPhone(value: string | null | undefined): string | null {
    if (!value) return null;
    let digits = value.replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export function isCustomerServiceWindowOpen(lastInboundAt: Date | null, now = new Date()): boolean {
    if (!lastInboundAt) return false;
    const age = now.getTime() - lastInboundAt.getTime();
    return age >= 0 && age < 24 * 60 * 60 * 1000;
}
