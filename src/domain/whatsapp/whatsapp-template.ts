export type TemplatePurpose =
    | 'invitation'
    | 'notification'
    | 'consent'
    | 'reminder_due'
    | 'reminder_overdue'
    | 'title_created'
    | 'title_settled'
    | 'charge';

/** Quantidade de variáveis do corpo que cada finalidade espera. */
export const PURPOSE_VARIABLE_COUNT: Record<TemplatePurpose, number> = {
    invitation: 3,
    notification: 3,
    consent: 3,
    reminder_due: 4,
    reminder_overdue: 4,
    title_created: 4,
    title_settled: 4,
    charge: 4,
};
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
] as const;
/** De onde vem o valor de uma variável do template ao montar uma mensagem. */
export type VariableSource = (typeof VARIABLE_SOURCES)[number];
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
    removeVariables(companyId: string, templateId: string): Promise<void>;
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
export function compatibleTemplate(
    template: MessageTemplate,
    purpose: TemplatePurpose,
    provider: 'META' | 'EVOLUTION' = 'META',
): boolean {
    const expected = PURPOSE_VARIABLE_COUNT[purpose];
    const hasDynamicUrlButton = template.buttons.some(
        b => b.type === 'URL' && /\{\{/.test(b.url ?? ''),
    );
    const hasUrlButton = template.buttons.some(b => b.type === 'URL');

    if (purpose === 'charge') {
        if (!hasDynamicUrlButton) return false;
    } else if (hasDynamicUrlButton) {
        return false;
    }

    if (purpose === 'invitation') {
        if (!hasUrlButton) return false;
    } else if (purpose === 'notification') {
        if (hasUrlButton) return false;
    }

    return (
        !template.requiresExtraParameters &&
        template.status === (provider === 'EVOLUTION' ? 'READY' : 'APPROVED') &&
        template.category === 'UTILITY' &&
        templateVariables(template.bodyText).length === expected &&
        templateVariables(template.bodyText).every((n, i) => n === i + 1) &&
        (provider === 'EVOLUTION' || !template.headerFormat || template.headerFormat === 'TEXT') &&
        !templateVariables(template.headerText ?? '').length
    );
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
    buttonUrlSuffixes?: string[],
): EvolutionTemplateMessage {
    const variables = templateVariables(template.bodyText);
    if (variables.some(number => typeof parameters[number - 1] !== 'string'))
        throw new Error('Parâmetros do template incompletos.');
    let urlButtonIndex = 0;
    const buttons = template.buttons.map(b => {
        if (b.type === 'URL' && b.url && buttonUrlSuffixes) {
            const suffix = buttonUrlSuffixes[urlButtonIndex++];
            if (suffix !== undefined) return { ...b, url: b.url.replace(/\{\{\d+\}\}/, suffix) };
        }
        return b;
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
