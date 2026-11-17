import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { appUrl } from '@/domain/web/app-url.js';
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
    TemplateFillError,
    templateDisplayName,
    useLabel,
    type EvolutionTemplateMessage,
    type IWhatsAppTemplateRepository,
    type LocalMessageTemplate,
    type MessageTemplate,
    type TemplateFields,
    type TemplatePurpose,
    type TemplateUse,
} from '@/domain/whatsapp/whatsapp-template.js';
import {
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    type IMetaClient,
    type IWhatsAppRepository,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';

/** Template pronto para o provedor. */
export type PreparedTemplate =
    | { kind: 'EVOLUTION'; message: EvolutionTemplateMessage }
    | {
          kind: 'META';
          name: string;
          language: string;
          parameters: string[];
          urlButtons: { index: number; text: string }[];
      };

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
    /**
     * Template do envio: o escolhido, se houver, ou o vinculado ao uso; null sem nenhum dos dois.
     * Na Evolution, vem com a mídia do cabeçalho.
     * @throws TemplateFillError template escolhido ou vinculado que não atende ao uso
     */
    async templateFor(
        companyId: string,
        use: TemplateUse,
        templateId: string | null,
    ): Promise<LocalMessageTemplate | null> {
        const { row, templates } = await this.catalog.catalog(companyId);
        let template: MessageTemplate | undefined;
        if (templateId) {
            template = templates.find(t => t.id === templateId);
            if (!template || !compatibleTemplate(template, use, row.provider))
                throw new TemplateFillError(
                    `O template escolhido não está pronto ou não atende a "${useLabel(use)}".`,
                );
        } else {
            const binding = (await this.repository.bindings(row.id)).find(b => b.purpose === use);
            if (!binding) return null;
            template = templates.find(
                t =>
                    t.id === binding.templateId &&
                    (row.provider === 'EVOLUTION' ||
                        (t.name === binding.name && t.language === binding.language)),
            );
            if (!template || !compatibleTemplate(template, use, row.provider))
                throw new TemplateFillError(
                    `O template vinculado a "${useLabel(use)}" está indisponível ou deixou de atender ao uso. Atualize os templates no perfil.`,
                );
        }
        if (row.provider !== 'EVOLUTION') return { ...template, headerMedia: null };
        const local = await this.repository.localTemplate(companyId, template.id);
        if (!local)
            throw new TemplateFillError(
                `O template ${templateDisplayName(template.name)} não existe mais.`,
            );
        return { ...template, headerMedia: local.headerMedia };
    }
    /**
     * Monta corpo e botões de site do template com os valores do envio, para o provedor da conexão.
     * @throws TemplateFillError campo sem valor ou link de botão ausente
     */
    prepare(
        provider: 'META' | 'EVOLUTION',
        template: LocalMessageTemplate,
        values: TemplateFields,
    ): PreparedTemplate {
        const parameters = resolveTemplateParameters(template, values);
        const urlButtons = this.urlButtons(template, values);
        if (provider === 'META')
            return {
                kind: 'META',
                name: template.name,
                language: template.language,
                parameters,
                urlButtons,
            };
        try {
            return {
                kind: 'EVOLUTION',
                message: renderEvolutionTemplate(
                    template,
                    parameters,
                    urlButtons,
                    this.previewImageUrl(),
                ),
            };
        } catch {
            throw new TemplateFillError(
                `A mídia do cabeçalho do template ${templateDisplayName(template.name)} está indisponível.`,
            );
        }
    }
    /** Parâmetro de cada botão de site, pelo link mapeado; vazio sem botão de site. */
    private urlButtons(template: MessageTemplate, values: TemplateFields) {
        if (!template.buttons.some(b => b.type === 'URL')) return [];
        const webUrl = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!webUrl) throw unfilled();
        return buttonLinkParameters(template, values, webUrl);
    }
    /** Endereço da imagem de prévia dos links do Kontal: a `og.png` que o app já serve. */
    private previewImageUrl(): string | undefined {
        const webUrl = this.config.get('KONTAL_WEB_URL', { infer: true });
        return webUrl ? appUrl(webUrl, '/og.png') : undefined;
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
