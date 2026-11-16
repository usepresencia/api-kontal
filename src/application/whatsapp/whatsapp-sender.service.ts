import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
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
    PURPOSE_FIELDS,
    urlButtonParameters,
    type TemplateFields,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';
import { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';

const CONSENT_REQUEST_BUTTON_IDS = [CONSENT_BUTTON_IDS.accept, CONSENT_BUTTON_IDS.refuse];

/** Valida e executa o envio de convites e notificações pela conexão de WhatsApp da empresa. */
@Injectable()
export class WhatsAppSenderService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly config: ConfigService<Env, true>,
        private readonly templates: WhatsAppTemplateDeliveryService,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}
    /**
     * Template da Meta vinculado à finalidade. Sem vínculo, vincula os padrões que a Meta
     * já aprovou depois da conexão e procura de novo.
     */
    private async metaTemplate(companyId: string, purpose: TemplatePurpose) {
        const bound = await this.templates.deliveryTemplate(companyId, purpose);
        if (bound) return bound;
        await this.defaults.bindApproved(companyId).catch(() => undefined);
        return this.templates.deliveryTemplate(companyId, purpose);
    }
    private async windowOpen(row: WhatsAppConnection, phone: string | null): Promise<boolean> {
        return (
            !!phone &&
            isCustomerServiceWindowOpen(await this.repo.lastInboundAt(row.companyId, row.id, phone))
        );
    }
    /** Template da Meta para o envio: o vinculado ou o configurado no ambiente, que não tem mapeamento. */
    private async selectedTemplate(companyId: string, kind: 'invitation' | 'notification') {
        const selected = await this.metaTemplate(companyId, kind);
        if (selected) return { name: selected.name, language: selected.language, selected };
        const name = this.config.get(
            kind === 'invitation'
                ? 'WHATSAPP_INVITATION_TEMPLATE_NAME'
                : 'WHATSAPP_NOTIFICATION_TEMPLATE_NAME',
            { infer: true },
        );
        return name
            ? { name, language: this.config.get('WHATSAPP_TEMPLATE_LANGUAGE', { infer: true }) }
            : null;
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
            !(await this.selectedTemplate(companyId, kind))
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
        if (row.provider === 'EVOLUTION') {
            const template = await this.templates.deliveryEvolutionTemplate(
                companyId,
                kind,
                fields,
            );
            if (template) await this.evolution.sendTemplate(row.instanceName!, recipient, template);
            else await this.evolution.send(row.instanceName!, recipient, text);
        } else {
            const token = this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`);
            if (await this.windowOpen(row, recipient)) {
                const accepted = await this.meta.sendText(
                    row.phoneNumberId!,
                    token,
                    recipient,
                    text,
                );
                if (accepted) return;
            }
            const template = await this.selectedTemplate(companyId, kind);
            if (!template) throw notConfigured();
            await this.meta.send(
                row.phoneNumberId!,
                token,
                recipient,
                template.name,
                template.language,
                template.selected
                    ? this.templates.parametersFor(template.selected, kind, fields)
                    : PURPOSE_FIELDS[kind].map(field => fields[field] ?? ''),
            );
        }
    }

    /** Envia uma mensagem iniciada pela empresa, sempre por template, para a finalidade informada. */
    async sendPurpose(
        companyId: string,
        phone: string,
        purpose: TemplatePurpose,
        fields: TemplateFields,
        buttonUrlSuffix?: string,
    ) {
        const recipient = normalizeWhatsAppPhone(phone);
        if (!recipient)
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O destinatário precisa de um telefone válido cadastrado.',
            );
        const row = await this.repo.find(companyId);
        if (!row || row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        const buttonIds = purpose === 'consent' ? CONSENT_REQUEST_BUTTON_IDS : undefined;
        if (row.provider === 'EVOLUTION') {
            const template = await this.templates.deliveryEvolutionTemplate(
                companyId,
                purpose,
                fields,
                buttonUrlSuffix,
            );
            if (!template) throw notConfigured();
            await this.evolution.sendTemplate(row.instanceName!, recipient, {
                ...template,
                ...(buttonIds ? { buttonIds } : {}),
            });
            return;
        }
        const template = await this.metaTemplate(companyId, purpose);
        if (!template) throw notConfigured();
        const parameters = this.templates.parametersFor(template, purpose, fields);
        const token = this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`);
        await this.meta.send(
            row.phoneNumberId!,
            token,
            recipient,
            template.name,
            template.language,
            parameters,
            buttonIds,
            urlButtonParameters(template.buttons, buttonUrlSuffix),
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

    /** Envia um template escolhido pelo id, para lembretes cujo template não é o padrão. */
    async sendTemplateById(
        companyId: string,
        phone: string,
        templateId: string,
        purpose: TemplatePurpose,
        fields: TemplateFields,
    ) {
        const recipient = normalizeWhatsAppPhone(phone);
        if (!recipient)
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O destinatário precisa de um telefone válido cadastrado.',
            );
        const row = await this.repo.find(companyId);
        if (!row || row.status !== 'CONNECTED' || !row.canSend) throw unavailable();
        const resolved = await this.templates.resolveForPurpose(
            companyId,
            templateId,
            purpose,
            fields,
        );
        if (resolved.kind === 'EVOLUTION') {
            await this.evolution.sendTemplate(row.instanceName!, recipient, resolved.message);
            return;
        }
        const token = this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`);
        await this.meta.send(
            row.phoneNumberId!,
            token,
            recipient,
            resolved.name,
            resolved.language,
            resolved.parameters,
        );
    }
}
