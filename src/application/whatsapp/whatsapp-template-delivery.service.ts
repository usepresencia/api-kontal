import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { validationError } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    compatibleTemplate,
    renderEvolutionTemplate,
    buttonLinkParameters,
    resolveTemplateParameters,
    templateNamespace,
    templateVariables,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
    type TemplateFields,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import {
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    type IMetaClient,
    type IWhatsAppRepository,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';

const unfilled = () =>
    validationError('Não foi possível preencher os dados do template selecionado.');

/** Escolhe, valida e prepara os templates usados nos envios de convites, notificações e conversas. */
@Injectable()
export class WhatsAppTemplateDeliveryService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly connections: IWhatsAppRepository,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        private readonly catalog: WhatsAppTemplateCatalogService,
        private readonly config: ConfigService<Env, true>,
    ) {}
    /** Situação do template escolhido para o uso informado e se o envio pode seguir com ele. */
    async bindingStatus(companyId: string, purpose: TemplatePurpose) {
        const row = await this.connections.find(companyId);
        if (!row || row.status !== 'CONNECTED' || !row.canSend)
            return {
                state: 'NO_CONNECTION' as const,
                provider: row?.provider ?? null,
                canSend: false,
            };
        const binding = (await this.repository.bindings(row.id)).find(b => b.purpose === purpose);
        if (!binding)
            return {
                state: 'NO_TEMPLATE' as const,
                provider: row.provider,
                canSend: row.provider === 'EVOLUTION',
            };
        const { templates } = await this.catalog.catalog(companyId);
        const template = templates.find(
            t => t.id === binding.templateId && t.name === binding.name,
        );
        const ready = !!template && compatibleTemplate(template, purpose, row.provider);
        return {
            state: ready ? ('READY' as const) : ('INVALID' as const),
            provider: row.provider,
            templateName: binding.name.startsWith(templateNamespace(companyId))
                ? binding.name.slice(templateNamespace(companyId).length)
                : binding.name,
            canSend: ready,
        };
    }
    /** Template da Meta vinculado à finalidade, com o mapeamento; null se não há vínculo. */
    async deliveryTemplate(
        companyId: string,
        purpose: TemplatePurpose,
    ): Promise<MessageTemplate | null> {
        const { row } = await this.catalog.context(companyId);
        if (row.provider !== 'META') return null;
        const binding = (await this.repository.bindings(row.id)).find(b => b.purpose === purpose);
        if (!binding) return null;
        const { templates } = await this.catalog.catalog(companyId);
        const template = templates.find(
            t =>
                t.id === binding.templateId &&
                t.name === binding.name &&
                t.language === binding.language,
        );
        if (!template || !compatibleTemplate(template, purpose))
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O template selecionado não está aprovado ou está incompatível. Atualize os templates no perfil.',
            );
        return template;
    }
    /** Mensagem da Evolution montada com o template vinculado à finalidade; null se não há vínculo. */
    async deliveryEvolutionTemplate(
        companyId: string,
        purpose: TemplatePurpose,
        fields: TemplateFields,
    ) {
        const { row } = await this.catalog.context(companyId);
        if (row.provider !== 'EVOLUTION') return null;
        const binding = (await this.repository.bindings(row.id)).find(b => b.purpose === purpose);
        if (!binding) return null;
        const { templates } = await this.catalog.catalog(companyId);
        const mapped = templates.find(t => t.id === binding.templateId);
        const local = mapped && (await this.repository.localTemplate(companyId, mapped.id));
        const template = mapped && local && { ...mapped, headerMedia: local.headerMedia };
        if (!template || !compatibleTemplate(template, purpose, 'EVOLUTION'))
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O template selecionado está indisponível ou incompatível. Atualize os templates no perfil.',
            );
        const parameters = this.parametersFor(template, purpose, fields);
        const buttonLinks = this.urlButtonsFor(template, purpose, fields);
        try {
            return renderEvolutionTemplate(template, parameters, buttonLinks);
        } catch {
            throw unfilled();
        }
    }
    /** Parâmetro de cada botão de site, pelo link mapeado; vazio sem botão de site. */
    urlButtonsFor(template: MessageTemplate, purpose: TemplatePurpose, fields: TemplateFields) {
        if (!template.buttons.some(b => b.type === 'URL')) return [];
        const webUrl = this.config.get('KONTAL_WEB_URL', { infer: true });
        const buttons = webUrl && buttonLinkParameters(template, purpose, fields, webUrl);
        if (!buttons) throw unfilled();
        return buttons;
    }
    /** Valores das variáveis do template pelo mapeamento, com os campos do envio. */
    parametersFor(template: MessageTemplate, purpose: TemplatePurpose, fields: TemplateFields) {
        const parameters = resolveTemplateParameters(template, purpose, fields);
        if (!parameters) throw unfilled();
        return parameters;
    }
    /** Prepara um template escolhido pelo id para a finalidade, preenchendo pelo mapeamento. */
    async resolveForPurpose(
        companyId: string,
        templateId: string,
        purpose: TemplatePurpose,
        fields: TemplateFields,
    ) {
        const { templates } = await this.catalog.catalog(companyId);
        const template = templates.find(t => t.id === templateId);
        if (!template)
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O template está indisponível ou ainda não foi aprovado.',
            );
        const parameters = this.parametersFor(template, purpose, fields);
        return { ...(await this.resolveForSend(companyId, templateId, parameters)), parameters };
    }
    /** Valida o template e os parâmetros para um envio manual e devolve o conteúdo pronto para o provedor. */
    async resolveForSend(companyId: string, templateId: string, parameters: string[]) {
        const { row, wabaId, token } = await this.catalog.context(companyId);
        const unavailable = () =>
            new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O template está indisponível ou ainda não foi aprovado.',
            );
        if (row.provider === 'EVOLUTION') {
            const template = await this.repository.localTemplate(companyId, templateId);
            if (!template || template.status !== 'READY') throw unavailable();
            this.assertParameters(template, parameters);
            this.assertNoSiteButton(template);
            try {
                const message = renderEvolutionTemplate(template, parameters);
                return { kind: 'EVOLUTION' as const, message, preview: message.body };
            } catch {
                throw unfilled();
            }
        }
        const template = (await this.meta.templates(wabaId, token)).find(
            t => t.id === templateId && t.name.startsWith(templateNamespace(companyId)),
        );
        if (
            !template ||
            template.status !== 'APPROVED' ||
            template.requiresExtraParameters ||
            (template.headerFormat && template.headerFormat !== 'TEXT') ||
            templateVariables(template.headerText ?? '').length
        )
            throw unavailable();
        this.assertParameters(template, parameters);
        this.assertNoSiteButton(template);
        return {
            kind: 'META' as const,
            name: template.name,
            language: template.language,
            preview: template.bodyText.replace(
                /\{\{(\d+)\}\}/g,
                (_, number) => parameters[Number(number) - 1],
            ),
        };
    }
    /** O link do botão de site só é preenchido nos envios automáticos, não na conversa. */
    private assertNoSiteButton(template: MessageTemplate) {
        if (template.buttons.some(button => button.type === 'URL'))
            throw validationError(
                'Templates com botão de site não podem ser enviados pela conversa: o link é preenchido só nos envios automáticos.',
            );
    }
    private assertParameters(template: MessageTemplate, parameters: string[]) {
        const variables = templateVariables(template.bodyText);
        if (
            parameters.length !== variables.length ||
            parameters.some(value => !value.trim() || value.length > 1024)
        )
            throw validationError('Preencha todas as variáveis do template.');
    }
}
