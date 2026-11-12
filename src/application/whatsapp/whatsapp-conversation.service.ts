import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import {
    WHATSAPP_MESSAGE_REPOSITORY,
    type IWhatsAppMessageRepository,
    type NewWhatsAppMessage,
} from '@/domain/whatsapp/whatsapp-message.js';
import { unavailable } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    EVOLUTION_CLIENT,
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    normalizeWhatsAppPhone,
    type IEvolutionClient,
    type IMetaClient,
    type IWhatsAppRepository,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 100;

/** Lê e alimenta a conversa da empresa com um contato pela conexão de WhatsApp. */
@Injectable()
export class WhatsAppConversationService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(WHATSAPP_MESSAGE_REPOSITORY) private readonly messages: IWhatsAppMessageRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly templates: WhatsAppTemplateDeliveryService,
    ) {}

    /** Mensagens trocadas com o contato, a situação da janela de 24 horas e se há envio de texto livre. */
    async conversation(companyId: string, connectionId: string, phone: string) {
        const row = await this.own(companyId, connectionId);
        return this.view(row, this.recipient(phone));
    }

    /** Envia uma mensagem livre; na API oficial exige a janela de conversa aberta. */
    async sendText(companyId: string, connectionId: string, phone: string, text: string) {
        const row = await this.sendable(companyId, connectionId);
        const recipient = this.recipient(phone);
        if (row.provider === 'EVOLUTION') {
            await this.evolution.send(row.instanceName!, recipient, text);
        } else {
            const { open } = await this.window(row, recipient);
            const accepted =
                open &&
                (await this.meta.sendText(row.phoneNumberId!, this.token(row), recipient, text));
            if (!accepted)
                throw new DomainError(
                    ErrorCode.WHATSAPP_UNAVAILABLE,
                    'A janela de conversa está fechada. Envie um template para reabri-la.',
                );
        }
        await this.record(row, recipient, 'TEXT', text);
        return this.view(row, recipient);
    }

    /** Envia um template aprovado preenchido com os parâmetros informados. */
    async sendTemplate(
        companyId: string,
        connectionId: string,
        phone: string,
        templateId: string,
        parameters: string[],
    ) {
        const row = await this.sendable(companyId, connectionId);
        const recipient = this.recipient(phone);
        const resolved = await this.templates.resolveForSend(companyId, templateId, parameters);
        if (resolved.kind === 'EVOLUTION')
            await this.evolution.sendTemplate(row.instanceName!, recipient, resolved.message);
        else
            await this.meta.send(
                row.phoneNumberId!,
                this.token(row),
                recipient,
                resolved.name,
                resolved.language,
                parameters,
            );
        await this.record(row, recipient, 'TEMPLATE', resolved.preview);
        return this.view(row, recipient);
    }

    private async own(companyId: string, connectionId: string) {
        const row = await this.repo.find(companyId);
        if (!row || row.id !== connectionId)
            throw new DomainError(ErrorCode.NOT_FOUND, 'Conexão WhatsApp não encontrada.');
        return row;
    }

    private async sendable(companyId: string, connectionId: string) {
        const row = await this.own(companyId, connectionId);
        if (row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        return row;
    }

    private recipient(phone: string): string {
        const recipient = normalizeWhatsAppPhone(phone);
        if (!recipient)
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'O destinatário precisa de um telefone válido.',
            );
        return recipient;
    }

    private token(row: WhatsAppConnection): string {
        return this.cipher.decrypt(row.tokenCiphertext!, `${row.companyId}:${row.id}`);
    }

    private async window(row: WhatsAppConnection, recipient: string) {
        if (row.provider !== 'META') return { open: true, expiresAt: null };
        const last = await this.repo.lastInboundAt(row.companyId, row.id, recipient);
        const expiresAt = last ? new Date(last.getTime() + WINDOW_MS) : null;
        return { open: !!expiresAt && expiresAt.getTime() > Date.now(), expiresAt };
    }

    private record(
        row: WhatsAppConnection,
        recipient: string,
        kind: NewWhatsAppMessage['kind'],
        body: string,
    ) {
        return this.messages.record({
            companyId: row.companyId,
            connectionId: row.id,
            contactPhone: recipient,
            direction: 'OUTBOUND',
            kind,
            body,
            sentAt: new Date(),
        });
    }

    private async view(row: WhatsAppConnection, recipient: string) {
        const [window, messages] = await Promise.all([
            this.window(row, recipient),
            this.messages.conversation(row.companyId, row.id, recipient, HISTORY_LIMIT),
        ]);
        return {
            connectionId: row.id,
            provider: row.provider,
            phone: recipient,
            window,
            canSendText: window.open,
            messages,
        };
    }
}
