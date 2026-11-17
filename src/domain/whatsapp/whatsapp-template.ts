export type TemplatePurpose =
    | 'invitation'
    | 'notification'
    | 'consent'
    | 'reminder_due'
    | 'reminder_overdue'
    | 'title_created'
    | 'title_settled'
    | 'charge';

export const TEMPLATE_PURPOSES: TemplatePurpose[] = [
    'invitation',
    'notification',
    'consent',
    'reminder_due',
    'reminder_overdue',
    'title_created',
    'title_settled',
    'charge',
];
export type TemplateCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
export const VARIABLE_SOURCES = [
    'MANUAL',
    'RECIPIENT_NAME',
    'RECIPIENT_PHONE',
    'REQUEST_TITLE',
    'REQUEST_DETAIL',
    'FIXED',
    'OWNER_FIRST_NAME',
    'COMPANY_NAME',
    'TITLE_DESCRIPTION',
    'TITLE_AMOUNT',
    'TITLE_DUE_DATE',
    'PAYMENT_LINK',
    'RECIPIENT_EMAIL',
    'ACTION_LINK',
] as const;
/** De onde vem o valor de uma variável do template ao montar uma mensagem. */
export type VariableSource = (typeof VARIABLE_SOURCES)[number];
/** Campo do Kontal que pode preencher uma variável. */
export type VariableField = Exclude<VariableSource, 'MANUAL' | 'FIXED'>;
/** Valores dos campos do Kontal disponíveis em um envio. */
export type TemplateFields = Partial<Record<VariableField, string>>;
/** Campos que levam um link do Kontal e podem preencher o botão de site. */
export const LINK_FIELDS = ['ACTION_LINK', 'PAYMENT_LINK'] as const;
export type LinkField = (typeof LINK_FIELDS)[number];
const TITLE_FIELDS: VariableField[] = [
    'RECIPIENT_NAME',
    'TITLE_DESCRIPTION',
    'TITLE_AMOUNT',
    'TITLE_DUE_DATE',
];
/** Campos que cada finalidade preenche no envio. */
export const PURPOSE_FIELDS: Record<TemplatePurpose, VariableField[]> = {
    invitation: ['RECIPIENT_NAME', 'COMPANY_NAME', 'RECIPIENT_EMAIL', 'ACTION_LINK'],
    notification: ['REQUEST_TITLE', 'REQUEST_DETAIL', 'ACTION_LINK'],
    consent: ['RECIPIENT_NAME', 'OWNER_FIRST_NAME', 'COMPANY_NAME'],
    reminder_due: TITLE_FIELDS,
    reminder_overdue: TITLE_FIELDS,
    title_created: TITLE_FIELDS,
    title_settled: TITLE_FIELDS,
    charge: [...TITLE_FIELDS, 'PAYMENT_LINK'],
};
/** Mapeamento de uma variável: campo do Kontal ou valor fixo, com valor alternativo para campo vazio. */
export interface TemplateVariable {
    source: VariableSource;
    value?: string | null;
    fallback?: string | null;
}
export type HeaderFormat = 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
export interface TemplateButton {
    type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER';
    text: string;
    url?: string;
    phoneNumber?: string;
    /** Link do Kontal que preenche o `{{1}}` da URL do botão de site. */
    link?: LinkField;
}
export interface TemplateDraft {
    name: string;
    language: string;
    category: TemplateCategory;
    bodyText: string;
    bodyExamples: string[];
    footerText?: string;
    header?: { format: HeaderFormat; text?: string; mediaId?: string };
    buttons: TemplateButton[];
    securityRecommendation?: boolean;
    codeExpirationMinutes?: number;
    /** Mapeamento de cada variável do corpo, na ordem {{1}}, {{2}}... */
    variables?: TemplateVariable[];
}
export interface MessageTemplate {
    requiresExtraParameters?: boolean;
    id: string;
    name: string;
    language: string;
    category: string;
    status: string;
    bodyText: string;
    headerFormat: HeaderFormat | null;
    headerText: string | null;
    footerText: string | null;
    buttons: TemplateButton[];
    /** Mapeamento de cada variável do corpo, na ordem {{1}}, {{2}}... */
    variables?: TemplateVariable[];
}
export interface TemplateBinding {
    purpose: TemplatePurpose;
    templateId: string;
    name: string;
    language: string;
}
export interface IWhatsAppTemplateRepository {
    variables(companyId: string): Promise<Record<string, TemplateVariable[]>>;
    saveVariables(
        companyId: string,
        templateId: string,
        variables: TemplateVariable[],
    ): Promise<void>;
    /** Apaga o mapeamento das variáveis e os links dos botões do template. */
    removeVariables(companyId: string, templateId: string): Promise<void>;
    buttonLinks(
        companyId: string,
    ): Promise<Record<string, { buttonIndex: number; source: LinkField }[]>>;
    saveButtonLinks(
        companyId: string,
        templateId: string,
        links: { buttonIndex: number; source: LinkField }[],
    ): Promise<void>;
    localTemplates(companyId: string): Promise<MessageTemplate[]>;
    localTemplate(companyId: string, id: string): Promise<LocalMessageTemplate | null>;
    saveLocal(
        companyId: string,
        draft: TemplateDraft,
        id?: string,
        media?: string | null,
    ): Promise<MessageTemplate>;
    removeLocal(companyId: string, id: string): Promise<boolean>;
    bindings(connectionId: string): Promise<TemplateBinding[]>;
    bind(connectionId: string, input: TemplateBinding): Promise<void>;
    unbind(connectionId: string, purpose: TemplatePurpose): Promise<void>;
    removeBindings(connectionId: string, templateId: string): Promise<void>;
    saveMedia(
        connectionId: string,
        handle: string,
        format: Exclude<HeaderFormat, 'TEXT'>,
    ): Promise<string>;
    media(connectionId: string, id: string, format: HeaderFormat): Promise<string | null>;
}
export interface LocalMessageTemplate extends MessageTemplate {
    headerMedia: string | null;
}
export interface EvolutionTemplateMessage {
    templateId: string;
    body: string;
    header: string | null;
    footer: string | null;
    buttons: TemplateButton[];
    /** Ids dos botões de resposta, na ordem; sem eles, o id é derivado do template. */
    buttonIds?: string[];
    media?: { format: 'IMAGE' | 'VIDEO' | 'DOCUMENT'; base64: string; mimetype: string };
}
export const WHATSAPP_TEMPLATE_REPOSITORY = Symbol('IWhatsAppTemplateRepository');
export function templateNamespace(companyId: string): string {
    return `kontal_${companyId.replaceAll('-', '')}_`;
}
export function templateVariables(body: string): number[] {
    return [...new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))].sort(
        (a, b) => a - b,
    );
}
/** Indica se o botão é de URL com variável, preenchida no envio. */
export const isDynamicUrl = (button: TemplateButton) =>
    button.type === 'URL' && /\{\{\d+\}\}/.test(button.url ?? '');

/** URL do botão de site: o endereço do app com a variável preenchida pelo link mapeado. */
export function appLinkUrl(webUrl: string): string {
    return `${webUrl.replace(/\/+$/, '')}/{{1}}`;
}

/** Origem de cada variável do corpo para a finalidade: o campo, o texto fixo ou null se não há de onde vir. */
function variableOrigins(
    template: MessageTemplate,
    purpose: TemplatePurpose,
): (VariableField | { fixed: string } | null)[] {
    const fields = PURPOSE_FIELDS[purpose];
    return templateVariables(template.bodyText).map((_, index) => {
        const variable = template.variables?.[index];
        if (!variable || variable.source === 'MANUAL') return null;
        if (variable.source === 'FIXED') {
            const fixed = variable.value?.trim();
            return fixed ? { fixed } : null;
        }
        return fields.includes(variable.source) ? variable.source : null;
    });
}

/** Links dos botões de site para a finalidade; null se algum botão não tem link dela. */
function buttonLinks(template: MessageTemplate, purpose: TemplatePurpose): LinkField[] | null {
    const links = template.buttons.filter(b => b.type === 'URL').map(b => b.link);
    return links.every(link => link && PURPOSE_FIELDS[purpose].includes(link))
        ? (links as LinkField[])
        : null;
}

/**
 * Parâmetro de cada botão de site: o caminho do link mapeado, relativo ao app, no índice do botão.
 * Null se o link falta, não é da finalidade ou não é um endereço do app.
 */
export function buttonLinkParameters(
    template: MessageTemplate,
    purpose: TemplatePurpose,
    values: TemplateFields,
    webUrl: string,
): { index: number; text: string }[] | null {
    if (!buttonLinks(template, purpose)) return null;
    const prefix = `${webUrl.replace(/\/+$/, '')}/`;
    const parameters: { index: number; text: string }[] = [];
    for (const [index, button] of template.buttons.entries()) {
        if (button.type !== 'URL') continue;
        const value = values[button.link!]?.trim();
        if (!value?.startsWith(prefix) || value.length === prefix.length) return null;
        parameters.push({ index, text: value.slice(prefix.length) });
    }
    return parameters;
}

/** Valores das variáveis do corpo para o envio, ou null se alguma ficar sem valor. */
export function resolveTemplateParameters(
    template: MessageTemplate,
    purpose: TemplatePurpose,
    values: TemplateFields,
): string[] | null {
    const parameters: string[] = [];
    for (const [index, origin] of variableOrigins(template, purpose).entries()) {
        if (!origin) return null;
        const value =
            typeof origin === 'string'
                ? values[origin]?.trim() || template.variables?.[index]?.fallback?.trim()
                : origin.fixed;
        if (!value) return null;
        parameters.push(value);
    }
    return parameters;
}

/** Link que a mensagem da finalidade precisa levar. */
const REQUIRED_LINK: Partial<Record<TemplatePurpose, LinkField>> = {
    invitation: 'ACTION_LINK',
    charge: 'PAYMENT_LINK',
};

export function compatibleTemplate(
    template: MessageTemplate,
    purpose: TemplatePurpose,
    provider: 'META' | 'EVOLUTION' = 'META',
): boolean {
    const origins = variableOrigins(template, purpose);
    const links = buttonLinks(template, purpose);
    const required = REQUIRED_LINK[purpose];
    return (
        links !== null &&
        (!required || links.includes(required) || origins.includes(required)) &&
        origins.every(origin => origin !== null) &&
        !template.requiresExtraParameters &&
        template.status === (provider === 'EVOLUTION' ? 'READY' : 'APPROVED') &&
        template.category === 'UTILITY' &&
        templateVariables(template.bodyText).every((n, i) => n === i + 1) &&
        (provider === 'EVOLUTION' || !template.headerFormat || template.headerFormat === 'TEXT') &&
        !templateVariables(template.headerText ?? '').length
    );
}

/** Finalidades que o template atende na conexão. */
export function templatePurposes(
    template: MessageTemplate,
    provider: 'META' | 'EVOLUTION',
): TemplatePurpose[] {
    return TEMPLATE_PURPOSES.filter(purpose => compatibleTemplate(template, purpose, provider));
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

/** Parâmetro de cada botão de URL dinâmica, pela posição do botão no template. */
export function urlButtonParameters(
    buttons: TemplateButton[],
    suffix: string | undefined,
): { index: number; text: string }[] | undefined {
    if (!suffix) return undefined;
    return buttons.flatMap((button, index) =>
        isDynamicUrl(button) ? [{ index, text: suffix }] : [],
    );
}

export function renderEvolutionTemplate(
    template: LocalMessageTemplate,
    parameters: string[],
    buttonLinks: { index: number; text: string }[] = [],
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
    return message;
}
