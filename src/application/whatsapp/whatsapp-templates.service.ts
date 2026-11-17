import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { pageOffset, type PageRequest } from '@/domain/pagination.js';
import { validationError } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    appLinkUrl,
    compatibleTemplate,
    isDynamicUrl,
    templateNamespace,
    templateUses,
    usableTemplate,
    useRequirementError,
    templateVariables,
    validateEvolutionDraft,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
    type TemplateDraft,
    type TemplatePurpose,
    type TemplateVariable,
} from '@/domain/whatsapp/whatsapp-template.js';
import { META_CLIENT, type IMetaClient } from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';

/** Mapeamento de cada variável do corpo, completando com preenchimento manual o que não foi mapeado. */
const variablesFor = (bodyText: string, variables: TemplateVariable[] = []): TemplateVariable[] =>
    templateVariables(bodyText).map((_, index) => variables[index] ?? { source: 'MANUAL' });

/** Lista, cria, edita, remove e escolhe os templates da empresa. */
@Injectable()
export class WhatsAppTemplatesService {
    constructor(
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        private readonly catalogs: WhatsAppTemplateCatalogService,
        private readonly config: ConfigService<Env, true>,
    ) {}
    /** Botões de site com a URL do app; os demais como vieram. */
    private withAppLinks(draft: TemplateDraft): TemplateDraft {
        if (!draft.buttons.some(b => b.type === 'URL')) return draft;
        const webUrl = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!webUrl)
            throw validationError(
                'Configure o endereço do app (KONTAL_WEB_URL) para usar botão de site.',
            );
        return {
            ...draft,
            buttons: draft.buttons.map(b =>
                b.type === 'URL' ? { ...b, url: appLinkUrl(webUrl) } : b,
            ),
        };
    }
    private view(companyId: string, template: MessageTemplate) {
        return { ...template, name: template.name.slice(templateNamespace(companyId).length) };
    }
    async list(companyId: string, page: PageRequest, search = '', status = 'ALL') {
        const { row, templates } = await this.catalogs.catalog(companyId);
        const items = templates
            .filter(
                t =>
                    (status === 'ALL' || t.status === status) &&
                    t.name.toLowerCase().includes(search.toLowerCase()),
            )
            .sort((a, b) => a.name.localeCompare(b.name));
        return {
            items: items.slice(pageOffset(page), pageOffset(page) + page.pageSize).map(t => ({
                ...(row.provider === 'META' ? this.view(companyId, t) : t),
                variables: variablesFor(t.bodyText, t.variables),
                uses: templateUses(t, row.provider),
                // Nome antigo, mantido para o web anterior a `uses`.
                purposes: templateUses(t, row.provider),
            })),
            ...page,
            total: items.length,
            bindings: await this.repository.bindings(row.id),
        };
    }
    private async components(
        connectionId: string,
        draft: TemplateDraft,
    ): Promise<Record<string, unknown>[]> {
        if (draft.category === 'AUTHENTICATION')
            return [
                { type: 'BODY', add_security_recommendation: draft.securityRecommendation ?? true },
                ...(draft.codeExpirationMinutes
                    ? [{ type: 'FOOTER', code_expiration_minutes: draft.codeExpirationMinutes }]
                    : []),
                {
                    type: 'BUTTONS',
                    buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copiar código' }],
                },
            ];
        const components: Record<string, unknown>[] = [];
        if (draft.header) {
            if (draft.header.format === 'TEXT')
                components.push({ type: 'HEADER', format: 'TEXT', text: draft.header.text });
            else {
                const handle = await this.repository.media(
                    connectionId,
                    draft.header.mediaId!,
                    draft.header.format,
                );
                if (!handle) throw validationError('Envie novamente a mídia deste cabeçalho.');
                components.push({
                    type: 'HEADER',
                    format: draft.header.format,
                    example: { header_handle: [handle] },
                });
            }
        }
        components.push({
            type: 'BODY',
            text: draft.bodyText,
            ...(draft.bodyExamples.length ? { example: { body_text: [draft.bodyExamples] } } : {}),
        });
        if (draft.footerText) components.push({ type: 'FOOTER', text: draft.footerText });
        if (draft.buttons.length)
            components.push({
                type: 'BUTTONS',
                buttons: draft.buttons.map(b => ({
                    type: b.type,
                    text: b.text,
                    ...(b.type === 'URL' ? { url: b.url } : {}),
                    ...(isDynamicUrl(b)
                        ? { example: [b.url!.replace(/\{\{\d+\}\}/, 'exemplo')] }
                        : {}),
                    ...(b.type === 'PHONE_NUMBER' ? { phone_number: b.phoneNumber } : {}),
                })),
            });
        return components;
    }
    async save(companyId: string, input: TemplateDraft, id?: string) {
        const draft = this.withAppLinks(input);
        const saved = await this.persist(companyId, draft, id);
        await this.repository.saveButtonLinks(
            companyId,
            saved.id,
            draft.buttons.flatMap((b, buttonIndex) =>
                b.type === 'URL' && b.link ? [{ buttonIndex, source: b.link }] : [],
            ),
        );
        await this.repository.saveVariables(
            companyId,
            saved.id,
            variablesFor(draft.bodyText, draft.variables),
        );
        if (id) await this.dropInvalidBindings(companyId, saved.id);
        return saved;
    }
    /** Remove os vínculos que o template editado deixou de atender (na Meta, a edição já os remove). */
    private async dropInvalidBindings(companyId: string, templateId: string) {
        const { row, templates } = await this.catalogs.catalog(companyId);
        if (row.provider !== 'EVOLUTION') return;
        const template = templates.find(t => t.id === templateId);
        for (const binding of await this.repository.bindings(row.id))
            if (
                binding.templateId === templateId &&
                (!template || !compatibleTemplate(template, binding.purpose, 'EVOLUTION'))
            )
                await this.repository.unbind(row.id, binding.purpose);
    }
    private async persist(companyId: string, draft: TemplateDraft, id?: string) {
        const { row, token, wabaId, templates } = await this.catalogs.catalog(companyId);
        if (
            row.provider === 'META' &&
            draft.category !== 'AUTHENTICATION' &&
            templateVariables(draft.bodyText).length !== draft.bodyExamples.length
        )
            throw validationError('Informe um exemplo para cada variável antes de enviar à Meta.');
        const existing = id ? templates.find(t => t.id === id) : undefined;
        if (id && !existing) throw new DomainError(ErrorCode.NOT_FOUND, 'Template não encontrado.');
        if (row.provider === 'EVOLUTION') {
            const error = validateEvolutionDraft(draft);
            if (error) throw validationError(error);
            let media: string | null = null;
            if (draft.header && draft.header.format !== 'TEXT') {
                media = await this.repository.media(
                    row.id,
                    draft.header.mediaId!,
                    draft.header.format,
                );
                if (!media || !media.startsWith('data:'))
                    throw validationError('Envie novamente a mídia deste cabeçalho.');
            }
            const saved = await this.repository.saveLocal(companyId, draft, id, media);
            return { id: saved.id, status: saved.status };
        }
        if (
            existing &&
            (this.view(companyId, existing).name !== draft.name ||
                existing.language !== draft.language)
        )
            throw validationError(
                'Nome e idioma não podem ser alterados na edição. Duplique o template.',
            );
        const components = await this.components(row.id, draft);
        const name = templateNamespace(companyId) + draft.name;
        if (existing) {
            await this.meta.updateTemplate(existing.id, token, draft.category, components);
            await this.repository.removeBindings(row.id, existing.id);
            return { id: existing.id, status: 'PENDING' };
        }
        return this.meta.createTemplate(
            wabaId,
            token,
            name,
            draft.language,
            draft.category,
            components,
        );
    }
    async remove(companyId: string, id: string) {
        const { row, token, wabaId, templates } = await this.catalogs.catalog(companyId);
        const template = templates.find(t => t.id === id);
        if (!template) throw new DomainError(ErrorCode.NOT_FOUND, 'Template não encontrado.');
        if (row.provider === 'EVOLUTION') {
            if (!(await this.repository.removeLocal(companyId, id)))
                throw new DomainError(ErrorCode.NOT_FOUND, 'Template não encontrado.');
            await this.repository.removeVariables(companyId, id);
            return;
        }
        await this.meta.deleteTemplate(wabaId, token, id, template.name);
        await this.repository.removeBindings(row.id, id);
        await this.repository.removeVariables(companyId, id);
    }
    async bind(companyId: string, purpose: TemplatePurpose, id: string | null) {
        const { row, templates } = await this.catalogs.catalog(companyId);
        if (!id) {
            await this.repository.unbind(row.id, purpose);
            return;
        }
        const template = templates.find(t => t.id === id);
        if (!template) throw new DomainError(ErrorCode.NOT_FOUND, 'Template não encontrado.');
        if (!usableTemplate(template, row.provider))
            throw validationError(
                `Escolha um template de utilidade ${row.provider === 'EVOLUTION' ? 'pronto para uso' : 'aprovado, sem mídia'}, sem variáveis no cabeçalho, com todas as variáveis do corpo mapeadas e com o link de cada botão de site.`,
            );
        const requirement = useRequirementError(template, purpose);
        if (requirement) throw validationError(requirement);
        await this.repository.bind(row.id, {
            purpose,
            templateId: id,
            name: template.name,
            language: template.language,
        });
    }
    async upload(companyId: string, file: { buffer: Buffer; mimetype: string; size: number }) {
        const { row, token } = await this.catalogs.context(companyId);
        const bytes = file.buffer;
        const format =
            file.mimetype === 'application/pdf' && bytes.subarray(0, 5).toString() === '%PDF-'
                ? 'DOCUMENT'
                : file.mimetype === 'image/png' &&
                    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                  ? 'IMAGE'
                  : file.mimetype === 'image/jpeg' &&
                      bytes[0] === 255 &&
                      bytes[1] === 216 &&
                      bytes[2] === 255
                    ? 'IMAGE'
                    : file.mimetype === 'video/mp4' && bytes.subarray(4, 8).toString() === 'ftyp'
                      ? 'VIDEO'
                      : null;
        if (
            !format ||
            !file.size ||
            file.size !== bytes.length ||
            file.size > (format === 'IMAGE' ? 5 : 16) * 1024 * 1024
        )
            throw validationError(
                'Arquivo inválido. Imagens até 5 MB; vídeos MP4 e PDFs até 16 MB.',
            );
        const handle =
            row.provider === 'EVOLUTION'
                ? `data:${file.mimetype};base64,${bytes.toString('base64')}`
                : await this.meta.uploadTemplateMedia(token, bytes, file.mimetype);
        return { mediaId: await this.repository.saveMedia(row.id, handle, format) };
    }
}
