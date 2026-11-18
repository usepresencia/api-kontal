import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { DEFAULT_AUTO_REPLIES, type AutoReplyKind } from '@/domain/whatsapp/default-templates.js';
import {
    WHATSAPP_AUTO_REPLY_REPOSITORY,
    type AutoReply,
    type IWhatsAppAutoReplyRepository,
} from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';

const KINDS: AutoReplyKind[] = ['ACCEPTED', 'REFUSED'];
const MAX_TEXT = 1024;
/** Limite do título de um botão de resposta no WhatsApp. */
const MAX_BUTTON = 20;
const PLACEHOLDERS = new Set(['nome', 'empresa']);

export interface AutoReplyItem extends AutoReply {
    kind: AutoReplyKind;
}

/** Respostas automáticas ao aceite ou à recusa do consentimento, editáveis pela empresa. */
@Injectable()
export class WhatsAppAutoRepliesService {
    constructor(
        @Inject(WHATSAPP_AUTO_REPLY_REPOSITORY)
        private readonly repository: IWhatsAppAutoReplyRepository,
    ) {}

    async list(companyId: string): Promise<AutoReplyItem[]> {
        await this.repository.seedMissing(companyId, DEFAULT_AUTO_REPLIES);
        const items: AutoReplyItem[] = [];
        for (const kind of KINDS) {
            const reply =
                (await this.repository.find(companyId, kind)) ?? DEFAULT_AUTO_REPLIES[kind];
            items.push({ kind, ...reply });
        }
        return items;
    }

    async save(companyId: string, kind: AutoReplyKind, reply: AutoReply): Promise<void> {
        const text = reply.text.trim();
        const button = reply.button.trim();
        const unknown = [...text.matchAll(/\{\{([^}]*)\}\}/g)]
            .map(match => match[1])
            .find(name => !PLACEHOLDERS.has(name));
        const problem =
            !text || text.length > MAX_TEXT
                ? `Escreva a mensagem com até ${MAX_TEXT} caracteres.`
                : !button || button.length > MAX_BUTTON
                  ? `O botão precisa ter de 1 a ${MAX_BUTTON} caracteres.`
                  : unknown !== undefined
                    ? `A variável {{${unknown}}} não existe. Use {{nome}} ou {{empresa}}.`
                    : null;
        if (problem) throw new DomainError(ErrorCode.VALIDATION_ERROR, problem);
        await this.repository.save(companyId, kind, { text, button });
    }
}
