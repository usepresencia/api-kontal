import { templateDisplayName, templateVariables, variableOrigin } from './template-text.js';
import {
    TEMPLATE_PURPOSES,
    type LinkField,
    type MessageTemplate,
    type TemplateUse,
    type VariableField,
} from './template-types.js';

const TITLE_FIELDS: VariableField[] = [
    'RECIPIENT_NAME',
    'RECIPIENT_PHONE',
    'COMPANY_NAME',
    'TITLE_DESCRIPTION',
    'TITLE_AMOUNT',
    'TITLE_DUE_DATE',
];
/** Campos dos avisos aos membros: os do título e a outra parte dele, fornecedor ou cliente. */
const MEMBER_TITLE_FIELDS: VariableField[] = [
    ...TITLE_FIELDS,
    'COUNTERPARTY_ROLE',
    'COUNTERPARTY_NAME',
    'ACTION_LINK',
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
    reminder_due: { always: [...TITLE_FIELDS, 'PAYMENT_LINK'], sometimes: [] },
    reminder_overdue: { always: [...TITLE_FIELDS, 'PAYMENT_LINK'], sometimes: [] },
    title_created: { always: TITLE_FIELDS, sometimes: ['PAYMENT_LINK'] },
    title_settled: { always: TITLE_FIELDS, sometimes: [] },
    charge: { always: [...TITLE_FIELDS, 'PAYMENT_LINK'], sometimes: [] },
    member_reminder_due: { always: MEMBER_TITLE_FIELDS, sometimes: [] },
    member_reminder_overdue: { always: MEMBER_TITLE_FIELDS, sometimes: [] },
    member_title_created: { always: MEMBER_TITLE_FIELDS, sometimes: [] },
    member_title_settled: { always: MEMBER_TITLE_FIELDS, sometimes: [] },
    member_movement_pending: {
        always: ['RECIPIENT_NAME', 'COMPANY_NAME', 'REQUEST_DETAIL', 'ACTION_LINK'],
        sometimes: [],
    },
};
/** Nome de cada uso, como a tela o mostra. */
const USE_LABELS: Record<TemplateUse, string> = {
    invitation: 'Convite de usuário',
    notification: 'Notificação contábil',
    consent: 'Pedido de consentimento',
    reminder_due: 'Lembrete de vencimento ao cliente',
    reminder_overdue: 'Aviso de atraso ao cliente',
    title_created: 'Título criado ao cliente',
    title_settled: 'Pagamento confirmado ao cliente',
    charge: 'Cobrança',
    member_reminder_due: 'Lembrete de vencimento ao membro',
    member_reminder_overdue: 'Aviso de atraso ao membro',
    member_title_created: 'Título criado ao membro',
    member_title_settled: 'Pagamento confirmado ao membro',
    member_movement_pending: 'Movimentação do banco pendente ao membro',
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
    COUNTERPARTY_ROLE: 'o papel da outra parte',
    COUNTERPARTY_NAME: 'o nome da outra parte',
};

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
export function missingField(
    template: MessageTemplate,
    field: VariableField,
    inButton: boolean,
): string {
    const name = templateDisplayName(template.name);
    const where = `${FIELD_LABELS[field]}${inButton ? ' no botão' : ''}`;
    return field === 'PAYMENT_LINK'
        ? `O template ${name} usa ${where}, mas este título não tem cobrança.`
        : `O template ${name} usa ${where}, que não tem valor neste envio.`;
}
