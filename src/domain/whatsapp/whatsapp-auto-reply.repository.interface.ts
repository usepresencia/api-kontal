import type { AutoReplyKind } from './default-templates.js';

export interface AutoReply {
    text: string;
    button: string;
}

export interface IWhatsAppAutoReplyRepository {
    find(companyId: string, kind: AutoReplyKind): Promise<AutoReply | null>;
    /** Cria as respostas que a empresa ainda não tem, sem sobrescrever edições. */
    seedMissing(companyId: string, replies: Record<AutoReplyKind, AutoReply>): Promise<void>;
    save(companyId: string, kind: AutoReplyKind, reply: AutoReply): Promise<void>;
}

export const WHATSAPP_AUTO_REPLY_REPOSITORY = Symbol('IWhatsAppAutoReplyRepository');
