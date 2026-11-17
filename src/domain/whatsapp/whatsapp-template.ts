import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { appUrl } from '@/domain/web/app-url.js';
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
/** Uso do template, como a tela o chama: onde a empresa escolheu usá-lo. */
export type TemplateUse = TemplatePurpose;
const TITLE_FIELDS: VariableField[] = [
    'RECIPIENT_NAME',
    'RECIPIENT_PHONE',
    'COMPANY_NAME',
    'TITLE_DESCRIPTION',
    'TITLE_AMOUNT',
    'TITLE_DUE_DATE',
];
/**
 * Campos que cada uso conhece: os que sempre têm valor e os que só às vezes têm.
 * Serve apenas aos avisos da tela; o envio busca os campos que o template pede.
 */
const USE_FIELDS: Record<TemplateUse, { always: VariableField[]; sometimes: VariableField[] }> = {
    invitation: {
        always: [
            'RECIPIENT_NAME',
            'RECIPIENT_PHONE',
            'RECIPIENT_EMAIL',
            'COMPANY_NAME',
            'ACTION_LINK',
        ],
        sometimes: [],
    },
    notification: {
        always: [
            'RECIPIENT_NAME',
            'RECIPIENT_PHONE',
            'COMPANY_NAME',
            'REQUEST_TITLE',
            'REQUEST_DETAIL',
            'ACTION_LINK',
        ],
        sometimes: [],
    },
    consent: {
        always: ['RECIPIENT_NAME', 'RECIPIENT_PHONE', 'OWNER_FIRST_NAME', 'COMPANY_NAME'],
        sometimes: [],
    },
    reminder_due: { always: TITLE_FIELDS, sometimes: ['PAYMENT_LINK'] },
    reminder_overdue: { always: TITLE_FIELDS, sometimes: ['PAYMENT_LINK'] },
    title_created: { always: TITLE_FIELDS, sometimes: ['PAYMENT_LINK'] },
    title_settled: { always: TITLE_FIELDS, sometimes: [] },
    charge: { always: [...TITLE_FIELDS, 'PAYMENT_LINK'], sometimes: [] },
};
/** Nome de cada uso, como a tela o mostra. */
const USE_LABELS: Record<TemplateUse, string> = {
    invitation: 'Convite de usuário',
    notification: 'Notificação contábil',
    consent: 'Pedido de consentimento',
    reminder_due: 'Lembrete de vencimento',
    reminder_overdue: 'Aviso de atraso',
    title_created: 'Título criado',
    title_settled: 'Pagamento confirmado',
    charge: 'Cobrança',
};
/** Nome do uso, como a tela o mostra. */
export function useLabel(use: TemplateUse): string {
    return USE_LABELS[use];
}
/** Nome de cada campo no meio de uma frase. */
const FIELD_LABELS: Record<VariableField, string> = {
    RECIPIENT_NAME: 'o nome do destinatário',
    RECIPIENT_PHONE: 'o telefone do destinatário',
    RECIPIENT_EMAIL: 'o e-mail do destinatário',
    REQUEST_TITLE: 'o assunto',
    REQUEST_DETAIL: 'o detalhe',
    OWNER_FIRST_NAME: 'o primeiro nome do dono',
    COMPANY_NAME: 'o nome da empresa',
    TITLE_DESCRIPTION: 'a descrição do título',
    TITLE_AMOUNT: 'o valor do título',
    TITLE_DUE_DATE: 'o vencimento do título',
    PAYMENT_LINK: 'o link de pagamento',
    ACTION_LINK: 'o link de acesso',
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
    /** Envia a imagem de prévia do Kontal junto do botão de site (Evolution); ausente vale como ligado. */
    linkPreview?: boolean;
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
    /** Envia a imagem de prévia do Kontal junto do botão de site (Evolution); ausente vale como ligado. */
    linkPreview?: boolean;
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
    /** Endereço da imagem de prévia do link, mostrada junto do botão de site. */
    previewImageUrl?: string;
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
    return appUrl(webUrl, '{{1}}');
}

/** Template não preenchível no envio, com o motivo em português para o histórico. */
export class TemplateFillError extends DomainError {
    constructor(message: string) {
        super(ErrorCode.TEMPLATE_UNFILLED, message);
        this.name = 'TemplateFillError';
    }
}

/** Nome do template sem o prefixo da empresa usado na Meta. */
export function templateDisplayName(name: string): string {
    return name.replace(/^kontal_[0-9a-f]{32}_/, '');
}

/** Texto fixo da variável, ou o campo que a preenche; null se não há de onde vir. */
function variableOrigin(
    variable: TemplateVariable | undefined,
): VariableField | { fixed: string } | null {
    if (!variable || variable.source === 'MANUAL') return null;
    if (variable.source === 'FIXED') {
        const fixed = variable.value?.trim();
        return fixed ? { fixed } : null;
    }
    return variable.source;
}

/** Indica se o template pode ser usado em envios automáticos no provedor, em qualquer uso. */
export function usableTemplate(template: MessageTemplate, provider: 'META' | 'EVOLUTION'): boolean {
    const numbers = templateVariables(template.bodyText);
    return (
        template.status === (provider === 'EVOLUTION' ? 'READY' : 'APPROVED') &&
        template.category === 'UTILITY' &&
        !template.requiresExtraParameters &&
        numbers.every((n, i) => n === i + 1) &&
        numbers.every((_, i) => variableOrigin(template.variables?.[i]) !== null) &&
        template.buttons.every(button => button.type !== 'URL' || !!button.link) &&
        (provider === 'EVOLUTION' || !template.headerFormat || template.headerFormat === 'TEXT') &&
        !templateVariables(template.headerText ?? '').length
    );
}

/** Campos que o template pede, pelas variáveis e pelos botões, sem repetir. */
export function templateFields(template: MessageTemplate): VariableField[] {
    const fields = [
        ...templateVariables(template.bodyText).map((_, i) =>
            variableOrigin(template.variables?.[i]),
        ),
        ...template.buttons.map(button => (button.type === 'URL' ? button.link : undefined)),
    ].filter((origin): origin is VariableField => typeof origin === 'string');
    return [...new Set(fields)];
}

/** Link que o uso precisa levar, por botão ou variável. */
const REQUIRED_LINK: Partial<Record<TemplateUse, { field: LinkField; message: string }>> = {
    invitation: {
        field: 'ACTION_LINK',
        message:
            'O convite precisa levar o link do convite: um botão de site ou uma variável com ele.',
    },
    charge: {
        field: 'PAYMENT_LINK',
        message:
            'A cobrança precisa levar o link de pagamento: um botão de site ou uma variável com ele.',
    },
};
const CONSENT_REQUIREMENT =
    'O pedido de consentimento precisa de dois botões de resposta rápida, "aceito" e "não aceito", nessa ordem.';

/** O que falta ao template para o uso escolhido; null se atende. */
export function useRequirementError(template: MessageTemplate, use: TemplateUse): string | null {
    const required = REQUIRED_LINK[use];
    if (required)
        return templateFields(template).includes(required.field) ? null : required.message;
    if (use === 'consent') {
        const [first, second] = template.buttons;
        return first?.type === 'QUICK_REPLY' && second?.type === 'QUICK_REPLY'
            ? null
            : CONSENT_REQUIREMENT;
    }
    return null;
}

export function compatibleTemplate(
    template: MessageTemplate,
    use: TemplateUse,
    provider: 'META' | 'EVOLUTION' = 'META',
): boolean {
    return usableTemplate(template, provider) && !useRequirementError(template, use);
}

/** Usos que o template atende na conexão. */
export function templateUses(
    template: MessageTemplate,
    provider: 'META' | 'EVOLUTION',
): TemplateUse[] {
    return TEMPLATE_PURPOSES.filter(use => compatibleTemplate(template, use, provider));
}

/** Avisos para a tela sobre campos que o template pede e que podem faltar no uso. */
export function fieldWarnings(template: MessageTemplate, use: TemplateUse): string[] {
    const known = USE_FIELDS[use];
    const warnings: string[] = [];
    const variables = templateVariables(template.bodyText).map((_, i) => template.variables?.[i]);
    const warn = (field: VariableField, inButton: boolean, fallback: boolean) => {
        if (known.always.includes(field)) return;
        const where = `Usa ${FIELD_LABELS[field]}${inButton ? ' no botão' : ''}`;
        const outcome = fallback ? 'vale o valor alternativo' : 'o envio falha';
        warnings.push(
            known.sometimes.includes(field)
                ? `${where}: em títulos sem cobrança ${outcome}.`
                : `${where}, que não existe neste uso: ${outcome}.`,
        );
    };
    const seen = new Set<VariableField>();
    for (const variable of variables) {
        const origin = variableOrigin(variable);
        if (typeof origin !== 'string' || seen.has(origin)) continue;
        seen.add(origin);
        warn(origin, false, !!variable?.fallback?.trim());
    }
    for (const button of template.buttons)
        if (button.type === 'URL' && button.link) warn(button.link, true, false);
    return warnings;
}

/** Motivo de um campo sem valor no envio. */
function missingField(template: MessageTemplate, field: VariableField, inButton: boolean): string {
    const name = templateDisplayName(template.name);
    const where = `${FIELD_LABELS[field]}${inButton ? ' no botão' : ''}`;
    return field === 'PAYMENT_LINK'
        ? `O template ${name} usa ${where}, mas este título não tem cobrança.`
        : `O template ${name} usa ${where}, que não tem valor neste envio.`;
}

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
    // A imagem do próprio template vale mais que a de prévia; sem botão de site não há link a mostrar.
    if (
        previewImageUrl &&
        !message.media &&
        template.linkPreview !== false &&
        template.buttons.some(button => button.type === 'URL')
    )
        message.previewImageUrl = previewImageUrl;
    return message;
}
