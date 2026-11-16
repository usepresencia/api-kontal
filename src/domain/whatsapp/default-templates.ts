import type { TemplateDraft, TemplatePurpose } from './whatsapp-template.js';

export interface DefaultTemplate {
    purpose: TemplatePurpose;
    draft: TemplateDraft;
}

const LANGUAGE = 'pt_BR';

/**
 * Templates criados ao conectar o WhatsApp, com os botões apontando para o endereço do app.
 * Sem o endereço, ficam de fora o convite e a cobrança, que dependem de link.
 */
export function defaultTemplates(webUrl: string | undefined): DefaultTemplate[] {
    const link = (path: string) => (webUrl ? new URL(path, webUrl).toString() : null);
    const invitationUrl = link('/convites');
    const chargeUrl = link('/pagar/');
    return [
        ...(invitationUrl ? [invitationTemplate(invitationUrl)] : []),
        ...DEFAULT_REMINDERS,
        ...(chargeUrl ? [chargeTemplate(`${chargeUrl}{{1}}`)] : []),
    ];
}

const invitationTemplate = (url: string): DefaultTemplate => ({
    purpose: 'invitation',
    draft: {
        name: 'kontal_convite_usuario',
        language: LANGUAGE,
        category: 'UTILITY',
        bodyText:
            'Olá, {{1}}! Você foi convidado para acessar {{2}} no Kontal. Entre com o e-mail {{3}} e clique no botão abaixo para aceitar.',
        bodyExamples: ['João Silva', 'Empresa Exemplo Ltda', 'joao@empresa.com.br'],
        buttons: [
            {
                type: 'URL',
                text: 'Aceitar convite',
                url,
            },
        ],
        variables: [
            { source: 'RECIPIENT_NAME' },
            { source: 'COMPANY_NAME' },
            { source: 'RECIPIENT_EMAIL' },
        ],
    },
});

/** Consentimento e avisos de título, que não dependem de link. */
const DEFAULT_REMINDERS: DefaultTemplate[] = [
    {
        purpose: 'consent',
        draft: {
            name: 'kontal_consentimento',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText:
                'Olá, {{1}}! Aqui é {{2}} da {{3}}. Podemos te enviar lembretes e avisos de pagamento por este WhatsApp? Você pode mudar de ideia quando quiser.',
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
    {
        purpose: 'reminder_due',
        draft: {
            name: 'kontal_lembrete_vencimento',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: 'Olá, {{1}}! O título {{2}} no valor de {{3}} vence em {{4}}.',
            bodyExamples: ['Maria', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'],
            buttons: [],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DESCRIPTION' },
                { source: 'TITLE_AMOUNT' },
                { source: 'TITLE_DUE_DATE' },
            ],
        },
    },
    {
        purpose: 'reminder_overdue',
        draft: {
            name: 'kontal_aviso_atraso',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText: 'Olá, {{1}}! O título {{2}} no valor de {{3}} venceu em {{4}}.',
            bodyExamples: ['Maria', 'Mensalidade de outubro', 'R$ 1.250,00', '09/11/2026'],
            buttons: [],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DESCRIPTION' },
                { source: 'TITLE_AMOUNT' },
                { source: 'TITLE_DUE_DATE' },
            ],
        },
    },
    {
        purpose: 'title_created',
        draft: {
            name: 'kontal_titulo_criado',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText:
                'Olá, {{1}}! Registramos o título {{2}} no valor de {{3}}, com vencimento em {{4}}.',
            bodyExamples: ['Maria', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'],
            buttons: [],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DESCRIPTION' },
                { source: 'TITLE_AMOUNT' },
                { source: 'TITLE_DUE_DATE' },
            ],
        },
    },
    {
        purpose: 'title_settled',
        draft: {
            name: 'kontal_pagamento_confirmado',
            language: LANGUAGE,
            category: 'UTILITY',
            bodyText:
                'Olá, {{1}}! Confirmamos o pagamento do título {{2}} no valor de {{3}} em {{4}}.',
            bodyExamples: ['Maria', 'Mensalidade de outubro', 'R$ 1.250,00', '12/11/2026'],
            buttons: [],
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DESCRIPTION' },
                { source: 'TITLE_AMOUNT' },
                { source: 'TITLE_DUE_DATE' },
            ],
        },
    },
];

const chargeTemplate = (url: string): DefaultTemplate => ({
    purpose: 'charge',
    draft: {
        name: 'kontal_cobranca',
        language: LANGUAGE,
        category: 'UTILITY',
        bodyText:
            'Olá, {{1}}! Segue o aviso de {{2}}, no valor de {{3}}, com vencimento em {{4}}. Clique no botão abaixo para pagar.',
        bodyExamples: ['Maria', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'],
        buttons: [
            {
                type: 'URL',
                text: 'Pagar agora',
                url,
            },
        ],
        variables: [
            { source: 'RECIPIENT_NAME' },
            { source: 'TITLE_DESCRIPTION' },
            { source: 'TITLE_AMOUNT' },
            { source: 'TITLE_DUE_DATE' },
        ],
    },
});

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
