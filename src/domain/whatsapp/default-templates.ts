import type { TemplateDraft, TemplatePurpose, TemplateVariable } from './whatsapp-template.js';

interface DefaultTemplate {
    purpose: TemplatePurpose;
    draft: TemplateDraft;
}

const LANGUAGE = 'pt_BR';

/**
 * Templates criados ao conectar o WhatsApp. Sem o endereço do app ficam de fora os que têm botão
 * de site, que leva um link do Kontal.
 */
export function defaultTemplates(webUrl: string | undefined): DefaultTemplate[] {
    const all = [INVITATION_TEMPLATE, ...DEFAULT_REMINDERS, CHARGE_TEMPLATE];
    return webUrl
        ? all
        : all.filter(({ draft }) => !draft.buttons.some(button => button.type === 'URL'));
}

const PAY_BUTTON: TemplateDraft['buttons'] = [
    { type: 'URL', text: 'Pagar agora', link: 'PAYMENT_LINK' },
];

const INVITATION_TEMPLATE: DefaultTemplate = {
    purpose: 'invitation',
    draft: {
        name: 'kontal_convite_usuario',
        language: LANGUAGE,
        category: 'UTILITY',
        bodyText: [
            'Olá, {{1}}!',
            'Você foi convidado para acessar {{2}} no Kontal.',
            '',
            '• *E-mail de acesso:* _{{3}}_',
            '',
            '_Clique no botão abaixo para aceitar._',
        ].join('\n'),
        bodyExamples: ['João Silva', 'Empresa Exemplo Ltda', 'joao@empresa.com.br'],
        buttons: [
            {
                type: 'URL',
                text: 'Aceitar convite',
                link: 'ACTION_LINK',
            },
        ],
        variables: [
            { source: 'RECIPIENT_NAME' },
            { source: 'COMPANY_NAME' },
            { source: 'RECIPIENT_EMAIL' },
        ],
    },
};

/** Texto de aviso de título: saudação, abertura, a lista de dados e o fecho em itálico. */
interface TitleCopy {
    intro: string;
    items: string[];
    closing: string;
}

function titleBody({ intro, items, closing }: TitleCopy): string {
    return ['Olá, {{1}}!', intro, '', ...items.map(item => `• ${item}`), '', `_${closing}_`].join(
        '\n',
    );
}

/** Variáveis {{1}} a {{4}} dos avisos de título; a quinta em diante varia com o público. */
const TITLE_VARIABLES: TemplateVariable[] = [
    { source: 'RECIPIENT_NAME' },
    { source: 'TITLE_DESCRIPTION' },
    { source: 'TITLE_AMOUNT' },
    { source: 'TITLE_DUE_DATE' },
];

/** Aviso ao cliente: a empresa aparece como quem recebe o pagamento. */
function clientTemplate(
    purpose: TemplatePurpose,
    name: string,
    copy: { intro: string; dateLabel: string; closing: string },
    buttons: TemplateDraft['buttons'] = [],
): DefaultTemplate {
    return {
        purpose,
        draft: {
            name,
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: titleBody({
                intro: copy.intro,
                items: [
                    '*Referente a:* _{{2}}_',
                    '*Valor:* _{{3}}_',
                    `*${copy.dateLabel}:* _{{4}}_`,
                    '*Recebedor:* _{{5}}_',
                ],
                closing: copy.closing,
            }),
            bodyExamples: [
                'Maria',
                'Mensalidade de novembro',
                'R$ 1.250,00',
                '15/11/2026',
                'Empresa Exemplo Ltda',
            ],
            buttons,
            variables: [...TITLE_VARIABLES, { source: 'COMPANY_NAME' }],
        },
    };
}

/** Aviso ao membro: a outra parte do título aparece como fornecedor ou cliente, e o botão abre o título. */
function memberTemplate(
    purpose: TemplatePurpose,
    name: string,
    copy: { intro: string; dateLabel: string; closing: string },
): DefaultTemplate {
    return {
        purpose,
        draft: {
            name,
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: titleBody({
                intro: copy.intro,
                items: [
                    '*Referente a:* _{{2}}_',
                    '*{{5}}:* _{{6}}_',
                    '*Valor:* _{{3}}_',
                    `*${copy.dateLabel}:* _{{4}}_`,
                ],
                closing: copy.closing,
            }),
            bodyExamples: [
                'Maria',
                'Aluguel de novembro',
                'R$ 1.250,00',
                '15/11/2026',
                'Fornecedor',
                'Imobiliária Exemplo Ltda',
            ],
            buttons: [{ type: 'URL', text: 'Ver no Kontal', link: 'ACTION_LINK' }],
            variables: [
                ...TITLE_VARIABLES,
                { source: 'COUNTERPARTY_ROLE' },
                { source: 'COUNTERPARTY_NAME', fallback: 'Não informado' },
            ],
        },
    };
}

/** Consentimento e avisos de título, que não dependem de link. */
const DEFAULT_REMINDERS: DefaultTemplate[] = [
    {
        purpose: 'consent',
        draft: {
            name: 'kontal_consentimento',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: [
                'Olá, {{1}}!',
                'Aqui é {{2}} da {{3}}. Podemos te enviar lembretes e avisos de pagamento por este WhatsApp?',
                '',
                '_Você pode mudar de ideia quando quiser._',
            ].join('\n'),
            bodyExamples: ['Maria', 'Carlos', 'Empresa Exemplo Ltda'],
            buttons: [
                { type: 'QUICK_REPLY', text: 'Aceito' },
                { type: 'QUICK_REPLY', text: 'Não quero' },
            ],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'OWNER_FIRST_NAME' },
                { source: 'COMPANY_NAME' },
            ],
        },
    },
    clientTemplate(
        'reminder_due',
        'kontal_lembrete_vencimento',
        {
            intro: 'Segue o lembrete de vencimento:',
            dateLabel: 'Vencimento',
            closing: 'Clique no botão abaixo para pagar.',
        },
        PAY_BUTTON,
    ),
    clientTemplate(
        'reminder_overdue',
        'kontal_aviso_atraso',
        {
            intro: 'O pagamento abaixo venceu e ainda não consta como recebido:',
            dateLabel: 'Venceu em',
            closing: 'Clique no botão abaixo para pagar.',
        },
        PAY_BUTTON,
    ),
    clientTemplate('title_created', 'kontal_titulo_criado', {
        intro: 'Uma nova cobrança foi registrada:',
        dateLabel: 'Vencimento',
        closing: 'Em caso de dúvida, fale com {{5}}.',
    }),
    clientTemplate('title_settled', 'kontal_pagamento_confirmado', {
        intro: 'Confirmamos o recebimento do seu pagamento:',
        dateLabel: 'Pago em',
        closing: 'Obrigado!',
    }),
    memberTemplate('member_reminder_due', 'kontal_membro_lembrete_vencimento', {
        intro: 'Segue o lembrete de vencimento:',
        dateLabel: 'Vencimento',
        closing: 'Clique no botão abaixo para ver.',
    }),
    memberTemplate('member_reminder_overdue', 'kontal_membro_aviso_atraso', {
        intro: 'O título abaixo venceu e ainda está em aberto:',
        dateLabel: 'Venceu em',
        closing: 'Clique no botão abaixo para ver.',
    }),
    memberTemplate('member_title_created', 'kontal_membro_titulo_criado', {
        intro: 'Um novo título foi registrado:',
        dateLabel: 'Vencimento',
        closing: 'Clique no botão abaixo para ver.',
    }),
    memberTemplate('member_title_settled', 'kontal_membro_pagamento_confirmado', {
        intro: 'A baixa do título foi registrada:',
        dateLabel: 'Baixa em',
        closing: 'Clique no botão abaixo para ver.',
    }),
    {
        purpose: 'member_movement_pending',
        draft: {
            name: 'kontal_membro_movimentacao_pendente',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: [
                'Olá, {{1}}!',
                'Uma movimentação na conta bancária da {{2}} precisa da sua decisão:',
                '',
                '• *Detalhes:* _{{3}}_',
                '',
                '_Clique no botão abaixo para ver._',
            ].join('\n'),
            bodyExamples: [
                'Maria',
                'Empresa Exemplo Ltda',
                'Pagador não identificado · R$ 150,00 · não achamos o pagador',
            ],
            buttons: [{ type: 'URL', text: 'Ver no Kontal', link: 'ACTION_LINK' }],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'COMPANY_NAME' },
                { source: 'REQUEST_DETAIL' },
            ],
        },
    },
];

const CHARGE_TEMPLATE: DefaultTemplate = clientTemplate(
    'charge',
    'kontal_cobranca',
    {
        intro: 'Segue a cobrança:',
        dateLabel: 'Vencimento',
        closing: 'Clique no botão abaixo para pagar.',
    },
    PAY_BUTTON,
);

export type AutoReplyKind = 'ACCEPTED' | 'REFUSED';

/** Respostas enviadas dentro da janela de 24 horas, sem template. `{{nome}}` e `{{empresa}}` são preenchidos no envio. */
export const DEFAULT_AUTO_REPLIES: Record<AutoReplyKind, { text: string; button: string }> = {
    ACCEPTED: {
        text: 'Combinado, {{nome}}! Você receberá os avisos da {{empresa}} por aqui.',
        button: 'Parar lembretes',
    },
    REFUSED: {
        text: 'Tudo bem, {{nome}}! Não enviaremos avisos por aqui. Se mudar de ideia, é só falar com a {{empresa}}.',
        button: 'Receber lembretes',
    },
};
