import { missingField } from './template-uses.js';
import {
    TemplateFillError,
    templateDisplayName,
    templateVariables,
    variableOrigin,
} from './template-text.js';
import type {
    EvolutionTemplateMessage,
    LocalMessageTemplate,
    MessageTemplate,
    TemplateDraft,
    TemplateFields,
} from './template-types.js';

/**
 * Parâmetro de cada botão de site: o caminho do link mapeado, relativo ao app, no índice do botão.
 * @throws TemplateFillError link ausente ou fora do endereço do app
 */
export function buttonLinkParameters(
    template: MessageTemplate,
    values: TemplateFields,
    webUrl: string,
): { index: number; text: string }[] {
    const prefix = `${webUrl.replace(/\/+$/, '')}/`;
    const parameters: { index: number; text: string }[] = [];
    for (const [index, button] of template.buttons.entries()) {
        if (button.type !== 'URL') continue;
        if (!button.link)
            throw new TemplateFillError(
                `O botão de site do template ${templateDisplayName(template.name)} não tem link mapeado.`,
            );
        const value = values[button.link]?.trim();
        if (!value) throw new TemplateFillError(missingField(template, button.link, true));
        if (!value.startsWith(prefix) || value.length === prefix.length)
            throw new TemplateFillError(
                `O link do botão do template ${templateDisplayName(template.name)} não é um endereço do Kontal.`,
            );
        parameters.push({ index, text: value.slice(prefix.length) });
    }
    return parameters;
}

/**
 * Valores das variáveis do corpo para o envio, pelo mapeamento e pelos valores alternativos.
 * @throws TemplateFillError variável manual ou sem valor
 */
export function resolveTemplateParameters(
    template: MessageTemplate,
    values: TemplateFields,
): string[] {
    return templateVariables(template.bodyText).map((_, index) => {
        const variable = template.variables?.[index];
        const origin = variableOrigin(variable);
        if (!origin)
            throw new TemplateFillError(
                `O template ${templateDisplayName(template.name)} tem variável de preenchimento manual e não serve a envios automáticos.`,
            );
        if (typeof origin !== 'string') return origin.fixed;
        const value = values[origin]?.trim() || variable?.fallback?.trim();
        if (!value) throw new TemplateFillError(missingField(template, origin, false));
        return value;
    });
}

/** Valida as combinações aceitas pelo endpoint interativo da Evolution. */
export function validateEvolutionDraft(draft: TemplateDraft): string | null {
    if (draft.category === 'AUTHENTICATION')
        return 'O formato OTP de autenticação pertence à API oficial da Meta.';
    const replies = draft.buttons.filter(button => button.type === 'QUICK_REPLY').length;
    if (replies && replies !== draft.buttons.length)
        return 'Use respostas rápidas ou botões de link/telefone, sem misturar os tipos.';
    if (draft.buttons.length > (replies ? 3 : 2))
        return replies
            ? 'Use até três respostas rápidas.'
            : 'Use até dois botões de link ou telefone.';
    if (draft.buttons.length && ['VIDEO', 'DOCUMENT'].includes(draft.header?.format ?? ''))
        return 'Botões podem acompanhar texto ou imagem. Para vídeo e PDF, remova os botões.';
    return null;
}

export function renderEvolutionTemplate(
    template: LocalMessageTemplate,
    parameters: string[],
    buttonLinks: { index: number; text: string }[] = [],
    previewImageUrl?: string,
): EvolutionTemplateMessage {
    const variables = templateVariables(template.bodyText);
    if (variables.some(number => typeof parameters[number - 1] !== 'string'))
        throw new Error('Parâmetros do template incompletos.');
    const buttons = template.buttons.map((button, index) => {
        const link = buttonLinks.find(item => item.index === index);
        return link && button.url
            ? { ...button, url: button.url.replace(/\{\{\d+\}\}/, () => link.text) }
            : button;
    });
    const message: EvolutionTemplateMessage = {
        templateId: template.id,
        body: template.bodyText.replace(
            /\{\{(\d+)\}\}/g,
            (_, number) => parameters[Number(number) - 1],
        ),
        header: template.headerText,
        footer: template.footerText,
        buttons,
    };
    if (template.headerFormat && template.headerFormat !== 'TEXT' && !template.headerMedia)
        throw new Error('Mídia do template indisponível.');
    if (template.headerMedia) {
        const match =
            /^data:(image\/png|image\/jpeg|video\/mp4|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(
                template.headerMedia,
            );
        if (!match || !template.headerFormat || template.headerFormat === 'TEXT')
            throw new Error('Mídia do template indisponível.');
        message.media = { format: template.headerFormat, mimetype: match[1], base64: match[2] };
    }
    if (
        previewImageUrl &&
        !message.media &&
        template.linkPreview !== false &&
        template.buttons.some(button => button.type === 'URL')
    )
        message.previewImageUrl = previewImageUrl;
    return message;
}
