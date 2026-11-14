import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { validationError } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    compatibleTemplate,
    renderEvolutionTemplate,
    templateNamespace,
    templateVariables,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import {
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    type IMetaClient,
    type IWhatsAppRepository,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';

/** Escolhe, valida e prepara os templates usados nos envios de convites, notificações e conversas. */
@Injectable()
export class WhatsAppTemplateDeliveryService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly connections: IWhatsAppRepository,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        private readonly catalog: WhatsAppTemplateCatalogService,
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
        const template =
            row.provider === 'EVOLUTION'
                ? await this.repository.localTemplate(companyId, binding.templateId)
                : (await this.meta.templates(row.wabaId ?? '', this.catalog.tokenOf(row))).find(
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
    async deliveryTemplate(companyId: string, purpose: TemplatePurpose) {
        const context = await this.catalog.context(companyId);
        if (context.row.provider !== 'META') return null;
        const binding = (await this.repository.bindings(context.row.id)).find(
            b => b.purpose === purpose,
        );
        if (!binding) return null;
        const template = (await this.meta.templates(context.wabaId, context.token)).find(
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
        return binding;
    }
    async deliveryEvolutionTemplate(
        companyId: string,
        purpose: TemplatePurpose,
        parameters: string[],
        buttonUrlSuffixes?: string[],
    ) {
        const { row } = await this.catalog.context(companyId);
        if (row.provider !== 'EVOLUTION') return null;
        const binding = (await this.repository.bindings(row.id)).find(b => b.purpose === purpose);
        if (!binding) return null;
        const template = await this.repository.localTemplate(companyId, binding.templateId);
        if (!template || !compatibleTemplate(template, purpose, 'EVOLUTION'))
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'O template selecionado está indisponível ou incompatível. Atualize os templates no perfil.',
            );
        try {
            return renderEvolutionTemplate(template, parameters, buttonUrlSuffixes);
        } catch {
            throw validationError('Não foi possível preencher os dados do template selecionado.');
        }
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
            try {
                const message = renderEvolutionTemplate(template, parameters);
                return { kind: 'EVOLUTION' as const, message, preview: message.body };
            } catch {
                throw validationError(
                    'Não foi possível preencher os dados do template selecionado.',
                );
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
    private assertParameters(template: MessageTemplate, parameters: string[]) {
        const variables = templateVariables(template.bodyText);
        if (
            parameters.length !== variables.length ||
            parameters.some(value => !value.trim() || value.length > 1024)
        )
            throw validationError('Preencha todas as variáveis do template.');
    }
}
