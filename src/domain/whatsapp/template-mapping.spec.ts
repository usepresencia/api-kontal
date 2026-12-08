import { describe, expect, it } from 'vitest';
import {
    appLinkUrl,
    buttonLinkParameters,
    compatibleTemplate,
    fieldWarnings,
    resolveTemplateParameters,
    TemplateFillError,
    templateFields,
    templateUses,
    usableTemplate,
    useRequirementError,
    type MessageTemplate,
    type TemplateButton,
    type TemplateFields,
} from './whatsapp-template.js';

const template = (patch: Partial<MessageTemplate> = {}): MessageTemplate => ({
    id: 't1',
    name: 'aviso',
    language: 'pt_BR',
    category: 'UTILITY',
    status: 'APPROVED',
    bodyText: '{{1}} {{2}} {{3}}',
    headerFormat: null,
    headerText: null,
    footerText: null,
    buttons: [],
    ...patch,
});
const titleFields: TemplateFields = {
    RECIPIENT_NAME: 'Maria',
    TITLE_DESCRIPTION: 'Mensalidade',
    TITLE_AMOUNT: 'R$ 10,00',
    TITLE_DUE_DATE: '15/11/2026',
};
const siteButton = (link?: 'ACTION_LINK' | 'PAYMENT_LINK'): TemplateButton => ({
    type: 'URL',
    text: 'Abrir',
    url: 'https://k.test/{{1}}',
    ...(link ? { link } : {}),
});
const consentButtons: TemplateButton[] = [
    { type: 'QUICK_REPLY', text: 'Aceito' },
    { type: 'QUICK_REPLY', text: 'Não quero' },
];
const fillError = (run: () => unknown) => {
    try {
        run();
    } catch (error) {
        expect(error).toBeInstanceOf(TemplateFillError);
        return (error as TemplateFillError).message;
    }
    throw new Error('esperava TemplateFillError');
};

describe('usableTemplate', () => {
    it('aceita template de título com botão de link de pagamento e nome da empresa', () => {
        const mapped = template({
            bodyText: 'Olá {{1}}, a {{2}} lembra de {{3}}',
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'COMPANY_NAME' },
                { source: 'TITLE_DESCRIPTION' },
            ],
            buttons: [siteButton('PAYMENT_LINK')],
        });
        expect(usableTemplate(mapped, 'META')).toBe(true);
    });

    it('recusa variável manual, texto fixo vazio e botão de site sem link', () => {
        const body = { bodyText: '{{1}}' };
        expect(
            usableTemplate(template({ ...body, variables: [{ source: 'MANUAL' }] }), 'META'),
        ).toBe(false);
        expect(
            usableTemplate(
                template({ ...body, variables: [{ source: 'FIXED', value: ' ' }] }),
                'META',
            ),
        ).toBe(false);
        expect(
            usableTemplate(
                template({
                    ...body,
                    variables: [{ source: 'RECIPIENT_NAME' }],
                    buttons: [siteButton()],
                }),
                'META',
            ),
        ).toBe(false);
    });

    it('segue as regras do provedor: status, categoria, sequência e cabeçalho', () => {
        const ok = template({ bodyText: '{{1}}', variables: [{ source: 'RECIPIENT_NAME' }] });
        expect(usableTemplate({ ...ok, status: 'PENDING' }, 'META')).toBe(false);
        expect(usableTemplate({ ...ok, status: 'READY' }, 'EVOLUTION')).toBe(true);
        expect(usableTemplate({ ...ok, category: 'MARKETING' }, 'META')).toBe(false);
        expect(usableTemplate({ ...ok, bodyText: '{{2}}' }, 'META')).toBe(false);
        expect(usableTemplate({ ...ok, headerFormat: 'IMAGE' }, 'META')).toBe(false);
        expect(usableTemplate({ ...ok, headerText: 'Oi {{1}}' }, 'META')).toBe(false);
    });
});

describe('useRequirementError', () => {
    const named = { bodyText: 'Olá {{1}}', variables: [{ source: 'RECIPIENT_NAME' as const }] };

    it('convite exige o link de acesso; cobrança, o link de pagamento', () => {
        expect(useRequirementError(template(named), 'invitation')).toMatch(/link do convite/);
        expect(
            useRequirementError(
                template({ ...named, buttons: [siteButton('ACTION_LINK')] }),
                'invitation',
            ),
        ).toBeNull();
        expect(useRequirementError(template(named), 'charge')).toMatch(/link de pagamento/);
        expect(
            useRequirementError(
                template({ bodyText: 'Pague em {{1}}', variables: [{ source: 'PAYMENT_LINK' }] }),
                'charge',
            ),
        ).toBeNull();
    });

    it('consentimento exige as duas respostas rápidas', () => {
        expect(useRequirementError(template(named), 'consent')).toMatch(/aceito/);
        expect(
            useRequirementError(template({ ...named, buttons: consentButtons }), 'consent'),
        ).toBeNull();
    });

    it('os demais usos não têm exigência', () => {
        for (const use of [
            'notification',
            'reminder_due',
            'reminder_overdue',
            'title_created',
            'title_settled',
        ] as const)
            expect(useRequirementError(template(named), use)).toBeNull();
    });
});

describe('compatibleTemplate e templateUses', () => {
    it('o template com botão de pagamento serve aos avisos de título e à cobrança', () => {
        const created = template({
            bodyText: 'Olá {{1}}',
            variables: [{ source: 'RECIPIENT_NAME' }],
            buttons: [siteButton('PAYMENT_LINK')],
        });
        expect(compatibleTemplate(created, 'title_created')).toBe(true);
        expect(templateUses(created, 'META')).toEqual([
            'notification',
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
        ]);
        expect(templateUses({ ...created, status: 'PENDING' }, 'META')).toEqual([]);
    });
});

describe('templateFields', () => {
    it('junta os campos das variáveis e dos botões, sem repetir', () => {
        const mapped = template({
            bodyText: '{{1}} {{2}} {{3}}',
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'FIXED', value: 'Kontal' },
                { source: 'RECIPIENT_NAME' },
            ],
            buttons: [siteButton('PAYMENT_LINK')],
        });
        expect(templateFields(mapped)).toEqual(['RECIPIENT_NAME', 'PAYMENT_LINK']);
    });
});

describe('fieldWarnings', () => {
    it('avisa que o link de pagamento só existe em títulos com cobrança', () => {
        const withLink = template({
            bodyText: 'Olá {{1}}',
            variables: [{ source: 'RECIPIENT_NAME' }],
            buttons: [siteButton('PAYMENT_LINK')],
        });
        expect(fieldWarnings(withLink, 'title_created')).toEqual([
            'Usa o link de pagamento no botão: em títulos sem cobrança o envio falha.',
        ]);
        expect(fieldWarnings(withLink, 'charge')).toEqual([]);
        expect(fieldWarnings(withLink, 'reminder_due')).toEqual([]);
    });

    it('avisa campo que não existe no uso, e cita o valor alternativo quando há', () => {
        const mapped = (fallback?: string) =>
            template({
                bodyText: '{{1}}',
                variables: [{ source: 'TITLE_AMOUNT', ...(fallback ? { fallback } : {}) }],
                buttons: consentButtons,
            });
        expect(fieldWarnings(mapped(), 'consent')).toEqual([
            'Usa o valor do título, que não existe neste uso: o envio falha.',
        ]);
        expect(fieldWarnings(mapped('—'), 'consent')).toEqual([
            'Usa o valor do título, que não existe neste uso: vale o valor alternativo.',
        ]);
    });
});

describe('resolveTemplateParameters', () => {
    it('preenche qualquer quantidade de variáveis pelo mapeamento, na ordem do mapeamento', () => {
        const mapped = template({
            bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}',
            variables: [
                { source: 'TITLE_AMOUNT' },
                { source: 'FIXED', value: 'Equipe Kontal' },
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DUE_DATE' },
                { source: 'COMPANY_NAME' },
            ],
        });
        expect(
            resolveTemplateParameters(mapped, { ...titleFields, COMPANY_NAME: 'Presencia' }),
        ).toEqual(['R$ 10,00', 'Equipe Kontal', 'Maria', '15/11/2026', 'Presencia']);
    });

    it('usa o valor alternativo quando o campo vem vazio e falha com o motivo sem ele', () => {
        const named = (fallback?: string) =>
            template({
                name: 'kontal_1234567890abcdef1234567890abcdef_lembrete',
                bodyText: 'Olá {{1}}',
                variables: [{ source: 'RECIPIENT_NAME', ...(fallback ? { fallback } : {}) }],
            });
        expect(resolveTemplateParameters(named('cliente'), {})).toEqual(['cliente']);
        expect(fillError(() => resolveTemplateParameters(named(), { RECIPIENT_NAME: ' ' }))).toBe(
            'O template lembrete usa o nome do destinatário, que não tem valor neste envio.',
        );
    });

    it('link de pagamento ausente explica que o título não tem cobrança', () => {
        const mapped = template({ bodyText: '{{1}}', variables: [{ source: 'PAYMENT_LINK' }] });
        expect(fillError(() => resolveTemplateParameters(mapped, titleFields))).toBe(
            'O template aviso usa o link de pagamento, mas este título não tem cobrança.',
        );
    });

    it('variável manual não é preenchida em envio automático', () => {
        const manual = template({ bodyText: '{{1}}', variables: [{ source: 'MANUAL' }] });
        expect(fillError(() => resolveTemplateParameters(manual, titleFields))).toBe(
            'O template aviso tem variável de preenchimento manual e não serve a envios automáticos.',
        );
    });
});

describe('buttonLinkParameters', () => {
    const withButton = (link: 'ACTION_LINK' | 'PAYMENT_LINK') =>
        template({
            bodyText: 'Olá',
            variables: [],
            buttons: [{ type: 'QUICK_REPLY', text: 'Ok' }, siteButton(link)],
        });

    it('o link do botão vira o caminho relativo ao app, no índice do botão', () => {
        expect(
            buttonLinkParameters(
                withButton('ACTION_LINK'),
                { ACTION_LINK: 'https://k.test/convites/abc' },
                'https://k.test/',
            ),
        ).toEqual([{ index: 1, text: 'convites/abc' }]);
    });

    it('sem cobrança, o botão de pagamento falha com o motivo', () => {
        expect(
            fillError(() => buttonLinkParameters(withButton('PAYMENT_LINK'), {}, 'https://k.test')),
        ).toBe(
            'O template aviso usa o link de pagamento no botão, mas este título não tem cobrança.',
        );
    });

    it('link de outro endereço falha', () => {
        expect(
            fillError(() =>
                buttonLinkParameters(
                    withButton('PAYMENT_LINK'),
                    { PAYMENT_LINK: 'https://outro.test/pagar/x' },
                    'https://k.test',
                ),
            ),
        ).toBe('O link do botão do template aviso não é um endereço do Kontal.');
    });

    it('template sem botão de site não tem parâmetros de botão', () => {
        expect(buttonLinkParameters(template(), {}, 'https://k.test')).toEqual([]);
    });

    it('a URL do botão de link é a do app com a variável', () => {
        expect(appLinkUrl('https://k.test/')).toBe('https://k.test/{{1}}');
    });
});
