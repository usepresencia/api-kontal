export type TemplatePurpose =
    | 'invitation'
    | 'notification'
    | 'consent'
    | 'reminder_due'
    | 'reminder_overdue'
    | 'title_created'
    | 'title_settled'
    | 'charge'
    | 'member_reminder_due'
    | 'member_reminder_overdue'
    | 'member_title_created'
    | 'member_title_settled'
    | 'member_movement_pending';

export const TEMPLATE_PURPOSES: TemplatePurpose[] = [
    'invitation',
    'notification',
    'consent',
    'reminder_due',
    'reminder_overdue',
    'title_created',
    'title_settled',
    'charge',
    'member_reminder_due',
    'member_reminder_overdue',
    'member_title_created',
    'member_title_settled',
    'member_movement_pending',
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
    'COUNTERPARTY_ROLE',
    'COUNTERPARTY_NAME',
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
