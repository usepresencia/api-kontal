import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import { notConfigured, unavailable } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    EVOLUTION_CLIENT,
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    normalizeWhatsAppPhone,
    isCustomerServiceWindowOpen,
    type IEvolutionClient,
    type IMetaClient,
    type IWhatsAppRepository,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { CONSENT_BUTTON_IDS } from '@/domain/consent/parse-consent-reply.js';
import {
    TemplateFillError,
    templateFields,
    useLabel,
    type LocalMessageTemplate,
    type TemplateFields,
    type TemplateUse,
    type VariableField,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';
import { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';

/** Valores do envio, ou a função que monta só os campos que o template pede. */
export type TemplateValues = TemplateFields | ((fields: VariableField[]) => TemplateFields);

const CONSENT_REQUEST_BUTTON_IDS = [CONSENT_BUTTON_IDS.accept, CONSENT_BUTTON_IDS.refuse];

/** Valida e executa o envio de convites e notificações pela conexão de WhatsApp da empresa. */
@Injectable()
export class WhatsAppSenderService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly templates: WhatsAppTemplateDeliveryService,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}
    /**
     * Template escolhido ou vinculado ao uso. Na Meta, sem vínculo, vincula os padrões que a Meta
     * já aprovou depois da conexão e procura de novo.
     */
    private async templateFor(
        row: WhatsAppConnection,
        use: TemplateUse,
        templateId: string | null,
    ) {
        const found = await this.templates.templateFor(row.companyId, use, templateId);
        if (found || templateId || row.provider !== 'META') return found;
        await this.defaults.bindApproved(row.companyId).catch(() => undefined);
        return this.templates.templateFor(row.companyId, use, null);
    }
    /** Envia o template preparado pelo provedor da conexão. */
    private async deliver(
        row: WhatsAppConnection,
        recipient: string,
        template: LocalMessageTemplate,
        values: TemplateValues,
        buttonIds?: string[],
    ) {
        const prepared = this.templates.prepare(
            row.provider,
            template,
            typeof values === 'function' ? values(templateFields(template)) : values,
        );
        if (prepared.kind === 'EVOLUTION') {
            await this.evolution.sendTemplate(row.instanceName!, recipient, {
                ...prepared.message,
                ...(buttonIds ? { buttonIds } : {}),
            });
            return;
        }
        const token = this.cipher.decrypt(row.tokenCiphertext!, `${row.companyId}:${row.id}`);
        await this.meta.send(
            row.phoneNumberId!,
            token,
            recipient,
            prepared.name,
            prepared.language,
            prepared.parameters,
            buttonIds,
            prepared.urlButtons,
        );
    }
    private async windowOpen(row: WhatsAppConnection, phone: string | null): Promise<boolean> {
        return (
            !!phone &&
            isCustomerServiceWindowOpen(await this.repo.lastInboundAt(row.companyId, row.id, phone))
        );
    }
    async assertCanSend(
        companyId: string,
        kind: 'invitation' | 'notification',
        phone?: string | null,
    ) {
        const row = await this.repo.find(companyId);
        if (!row || row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        if (
            row.provider === 'META' &&
            !(phone && (await this.windowOpen(row, normalizeWhatsAppPhone(phone)))) &&
            !(await this.templateFor(row, kind, null))
        )
            throw notConfigured();
        return row;
    }
    async send(
        companyId: string,
        phone: string,
        kind: 'invitation' | 'notification',
        text: string,
        fields: TemplateFields,
    ) {
        const recipient = normalizeWhatsAppPhone(phone);
        if (!recipient)
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O destinatário precisa de um telefone válido cadastrado.',
            );
        const row = await this.assertCanSend(companyId, kind, recipient);
        if (row.provider === 'META' && (await this.windowOpen(row, recipient))) {
            const token = this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`);
            if (await this.meta.sendText(row.phoneNumberId!, token, recipient, text)) return;
        }
        const template = await this.templateFor(row, kind, null);
        if (template) return this.deliver(row, recipient, template, fields);
        if (row.provider !== 'EVOLUTION') throw notConfigured();
        await this.evolution.send(row.instanceName!, recipient, text);
    }

    /**
     * Envia uma mensagem iniciada pela empresa, sempre por template: o escolhido, se houver,
     * ou o vinculado ao uso.
     * @throws TemplateFillError sem template para o uso ou com campo sem valor
     */
    async sendTemplate(
        companyId: string,
        phone: string,
        use: TemplateUse,
        templateId: string | null,
        values: TemplateValues,
    ) {
        const recipient = normalizeWhatsAppPhone(phone);
        if (!recipient)
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O destinatário precisa de um telefone válido cadastrado.',
            );
        const row = await this.repo.find(companyId);
        if (!row || row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        const template = await this.templateFor(row, use, templateId);
        if (!template)
            throw new TemplateFillError(`Nenhum template escolhido para "${useLabel(use)}".`);
        await this.deliver(
            row,
            recipient,
            template,
            values,
            use === 'consent' ? CONSENT_REQUEST_BUTTON_IDS : undefined,
        );
    }

    /** Responde dentro da janela de 24 horas com um botão; falha se a janela já fechou. */
    async replyWithButton(
        companyId: string,
        phone: string,
        text: string,
        button: { id: string; title: string },
    ): Promise<void> {
        const recipient = normalizeWhatsAppPhone(phone);
        const row = await this.repo.find(companyId);
        if (!recipient || !row || row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        if (row.provider === 'EVOLUTION') {
            await this.evolution.sendButtons(row.instanceName!, recipient, text, button);
            return;
        }
        const token = this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`);
        const sent = await this.meta.sendInteractiveButtons(
            row.phoneNumberId!,
            token,
            recipient,
            text,
            button,
        );
        if (!sent) throw unavailable();
    }
}
