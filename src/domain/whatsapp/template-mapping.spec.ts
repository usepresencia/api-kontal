import { describe, expect, it } from 'vitest';
import {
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

    it('variável sem mapeamento segue a ordem da finalidade, como nos templates antigos', () => {
        const legacy = template({ variables: [{ source: 'MANUAL' }] });
        expect(
            resolveTemplateParameters(legacy, 'consent', {
                RECIPIENT_NAME: 'Maria',
                OWNER_FIRST_NAME: 'João',
                COMPANY_NAME: 'Padaria',
            }),
        ).toEqual(['Maria', 'João', 'Padaria']);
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

    it('recusa variável ligada a campo que a finalidade não tem, ou sem mapeamento além da ordem', () => {
        expect(
            compatibleTemplate(
                template({ bodyText: '{{1}}', variables: [{ source: 'TITLE_AMOUNT' }] }),
                'notification',
            ),
        ).toBe(false);
        expect(
            compatibleTemplate(template({ bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}' }), 'consent'),
        ).toBe(false);
        expect(
            compatibleTemplate(
                template({ bodyText: '{{1}}', variables: [{ source: 'FIXED', value: ' ' }] }),
                'notification',
            ),
        ).toBe(false);
    });

    it('a cobrança precisa levar o link: botão de URL dinâmica ou variável do link no corpo', () => {
        const button = {
            type: 'URL' as const,
            text: 'Pagar',
            url: 'https://kontal.test/pagar/{{1}}',
        };
        expect(
            compatibleTemplate(
                template({ bodyText: '{{1}} {{2}} {{3}} {{4}}', buttons: [button] }),
                'charge',
            ),
        ).toBe(true);
        expect(
            compatibleTemplate(template({ bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}' }), 'charge'),
        ).toBe(true);
        expect(
            compatibleTemplate(template({ bodyText: '{{1}} {{2}} {{3}} {{4}}' }), 'charge'),
        ).toBe(false);
    });

    it('o convite precisa levar o link: botão de URL fixa ou variável do link no corpo', () => {
        const button = {
            type: 'URL' as const,
            text: 'Aceitar',
            url: 'https://kontal.test/convites',
        };
        expect(compatibleTemplate(template({ buttons: [button] }), 'invitation')).toBe(true);
        expect(
            compatibleTemplate(template({ bodyText: '{{1}} {{2}} {{3}} {{4}}' }), 'invitation'),
        ).toBe(true);
        expect(compatibleTemplate(template(), 'invitation')).toBe(false);
    });

    it('botão de URL dinâmica só serve para a cobrança, que é a única que preenche o link', () => {
        const button = { type: 'URL' as const, text: 'Abrir', url: 'https://kontal.test/x/{{1}}' };
        expect(compatibleTemplate(template({ buttons: [button] }), 'notification')).toBe(false);
    });
});

describe('templatePurposes', () => {
    it('lista as finalidades que o template atende', () => {
        expect(templatePurposes(template(), 'META')).toEqual(
            expect.arrayContaining(['notification', 'consent']),
        );
        expect(templatePurposes(template(), 'META')).not.toContain('invitation');
        expect(templatePurposes(template({ status: 'PENDING' }), 'META')).toEqual([]);
    });
});
