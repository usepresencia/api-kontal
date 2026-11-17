import { describe, expect, it } from 'vitest';
import {
    appLinkUrl,
    buttonLinkParameters,
    compatibleTemplate,
    resolveTemplateParameters,
    templatePurposes,
    type MessageTemplate,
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

describe('resolveTemplateParameters', () => {
    it('preenche qualquer quantidade de variáveis pelo mapeamento, na ordem do mapeamento', () => {
        const mapped = template({
            bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}',
            variables: [
                { source: 'TITLE_AMOUNT' },
                { source: 'FIXED', value: 'Equipe Kontal' },
                { source: 'RECIPIENT_NAME' },
                { source: 'TITLE_DUE_DATE' },
                { source: 'TITLE_DESCRIPTION' },
            ],
        });
        expect(resolveTemplateParameters(mapped, 'reminder_due', titleFields)).toEqual([
            'R$ 10,00',
            'Equipe Kontal',
            'Maria',
            '15/11/2026',
            'Mensalidade',
        ]);
    });

    it('usa o valor alternativo quando o campo vem vazio e falha sem ele', () => {
        const mapped = template({
            bodyText: 'Olá {{1}}',
            variables: [{ source: 'RECIPIENT_NAME', fallback: 'cliente' }],
        });
        expect(resolveTemplateParameters(mapped, 'reminder_due', {})).toEqual(['cliente']);
        expect(
            resolveTemplateParameters(
                template({ bodyText: 'Olá {{1}}', variables: [{ source: 'RECIPIENT_NAME' }] }),
                'reminder_due',
                { RECIPIENT_NAME: '  ' },
            ),
        ).toBeNull();
    });

    it('variável MANUAL não é preenchida em envio automático', () => {
        const manual = template({
            variables: [{ source: 'MANUAL' }, { source: 'MANUAL' }, { source: 'MANUAL' }],
        });
        expect(
            resolveTemplateParameters(manual, 'consent', {
                RECIPIENT_NAME: 'A',
                OWNER_FIRST_NAME: 'B',
                COMPANY_NAME: 'C',
            }),
        ).toBeNull();
        expect(compatibleTemplate(manual, 'consent')).toBe(false);
    });

    it('campo que a finalidade não oferece não é preenchido', () => {
        const mapped = template({ bodyText: '{{1}}', variables: [{ source: 'PAYMENT_LINK' }] });
        expect(
            resolveTemplateParameters(mapped, 'reminder_due', {
                ...titleFields,
                PAYMENT_LINK: 'https://kontal.test/pagar/x',
            }),
        ).toBeNull();
    });
});

describe('compatibleTemplate pelo mapeamento', () => {
    it('aceita qualquer quantidade de variáveis quando todas têm de onde vir', () => {
        const mapped = template({
            bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}',
            variables: [
                { source: 'REQUEST_DETAIL' },
                { source: 'REQUEST_TITLE' },
                { source: 'FIXED', value: 'Kontal' },
                { source: 'ACTION_LINK' },
                { source: 'REQUEST_TITLE' },
            ],
        });
        expect(compatibleTemplate(mapped, 'notification')).toBe(true);
    });

    it('recusa variável ligada a campo que a finalidade não tem, ou texto fixo vazio', () => {
        expect(
            compatibleTemplate(
                template({ bodyText: '{{1}}', variables: [{ source: 'TITLE_AMOUNT' }] }),
                'notification',
            ),
        ).toBe(false);
        expect(
            compatibleTemplate(
                template({ bodyText: '{{1}}', variables: [{ source: 'FIXED', value: ' ' }] }),
                'notification',
            ),
        ).toBe(false);
    });

    it('convite e cobrança exigem o próprio link; botão de site sem link é incompatível', () => {
        const btn = (link?: 'ACTION_LINK' | 'PAYMENT_LINK') => ({
            type: 'URL' as const,
            text: 'Abrir',
            url: 'https://k.test/{{1}}',
            ...(link ? { link } : {}),
        });
        const mapped = {
            bodyText: 'Olá {{1}}',
            variables: [{ source: 'RECIPIENT_NAME' as const }],
        };
        expect(
            compatibleTemplate(
                template({ ...mapped, buttons: [btn('ACTION_LINK')] }),
                'invitation',
            ),
        ).toBe(true);
        expect(compatibleTemplate(template({ ...mapped, buttons: [] }), 'invitation')).toBe(false);
        expect(
            compatibleTemplate(template({ ...mapped, buttons: [btn('PAYMENT_LINK')] }), 'charge'),
        ).toBe(true);
        expect(compatibleTemplate(template({ ...mapped, buttons: [btn()] }), 'notification')).toBe(
            false,
        );
        expect(
            compatibleTemplate(
                template({ ...mapped, buttons: [btn('PAYMENT_LINK')] }),
                'invitation',
            ),
        ).toBe(false);
    });

    it('o link pode vir de uma variável do corpo', () => {
        const body = (source: 'ACTION_LINK' | 'PAYMENT_LINK') =>
            template({ bodyText: 'Acesse {{1}}', variables: [{ source }] });
        expect(compatibleTemplate(body('ACTION_LINK'), 'invitation')).toBe(true);
        expect(compatibleTemplate(body('PAYMENT_LINK'), 'charge')).toBe(true);
    });
});

describe('buttonLinkParameters', () => {
    const withButton = (link: 'ACTION_LINK' | 'PAYMENT_LINK') =>
        template({
            bodyText: 'Olá',
            variables: [],
            buttons: [
                { type: 'QUICK_REPLY', text: 'Ok' },
                { type: 'URL', text: 'Abrir', url: 'https://k.test/{{1}}', link },
            ],
        });

    it('o link do botão vira o caminho relativo ao app, no índice do botão', () => {
        expect(
            buttonLinkParameters(
                withButton('ACTION_LINK'),
                'invitation',
                { ACTION_LINK: 'https://k.test/convites/abc' },
                'https://k.test/',
            ),
        ).toEqual([{ index: 1, text: 'convites/abc' }]);
    });

    it('link de outro endereço, ausente ou de outra finalidade bloqueia', () => {
        const t = withButton('PAYMENT_LINK');
        expect(
            buttonLinkParameters(
                t,
                'charge',
                { PAYMENT_LINK: 'https://outro.test/pagar/x' },
                'https://k.test',
            ),
        ).toBeNull();
        expect(buttonLinkParameters(t, 'charge', {}, 'https://k.test')).toBeNull();
        expect(
            buttonLinkParameters(
                t,
                'invitation',
                { PAYMENT_LINK: 'https://k.test/pagar/x' },
                'https://k.test',
            ),
        ).toBeNull();
    });

    it('template sem botão de site não tem parâmetros de botão', () => {
        expect(buttonLinkParameters(template(), 'consent', {}, 'https://k.test')).toEqual([]);
    });

    it('a URL do botão de link é a do app com a variável', () => {
        expect(appLinkUrl('https://k.test/')).toBe('https://k.test/{{1}}');
    });
});

describe('templatePurposes', () => {
    it('lista as finalidades que o template atende', () => {
        const consent = template({
            variables: [
                { source: 'RECIPIENT_NAME' },
                { source: 'OWNER_FIRST_NAME' },
                { source: 'COMPANY_NAME' },
            ],
        });
        expect(templatePurposes(consent, 'META')).toEqual(['consent']);
        expect(templatePurposes({ ...consent, status: 'PENDING' }, 'META')).toEqual([]);
    });
});
