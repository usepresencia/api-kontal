import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTO_REPLIES, defaultTemplates } from './default-templates.js';
import {
    VARIABLE_SOURCES,
    compatibleTemplate,
    templateVariables,
    type MessageTemplate,
    type TemplatePurpose,
} from './whatsapp-template.js';

const DEFAULT_TEMPLATES = defaultTemplates('https://kontal.test');

function asMessageTemplate(index: number, status: string): MessageTemplate {
    const draft = DEFAULT_TEMPLATES[index].draft;
    return {
        id: `t${index}`,
        name: draft.name,
        language: draft.language,
        category: draft.category,
        status,
        bodyText: draft.bodyText,
        headerFormat: null,
        headerText: null,
        footerText: draft.footerText ?? null,
        buttons: draft.buttons,
        variables: draft.variables,
    };
}

describe('templates padrão', () => {
    it('cobrem as finalidades de convite, consentimento e lembretes', () => {
        expect(DEFAULT_TEMPLATES.map(t => t.purpose)).toEqual([
            'invitation',
            'consent',
            'reminder_due',
            'reminder_overdue',
            'title_created',
            'title_settled',
            'charge',
        ] satisfies TemplatePurpose[]);
    });
    it('usam o idioma pt_BR e nomes únicos', () => {
        expect(new Set(DEFAULT_TEMPLATES.map(t => t.draft.name)).size).toBe(7);
        expect(DEFAULT_TEMPLATES.every(t => t.draft.language === 'pt_BR')).toBe(true);
    });
    it('mapeiam cada variável do corpo a uma fonte conhecida e trazem um exemplo', () => {
        for (const { draft } of DEFAULT_TEMPLATES) {
            const count = templateVariables(draft.bodyText).length;
            expect(draft.variables).toHaveLength(count);
            expect(draft.bodyExamples).toHaveLength(count);
            for (const variable of draft.variables ?? [])
                expect(VARIABLE_SOURCES).toContain(variable.source);
        }
    });
    it('o pedido de consentimento tem os botões Aceito e Não quero (até 25 caracteres)', () => {
        const consent = DEFAULT_TEMPLATES.find(t => t.purpose === 'consent')!.draft;
        const buttons = consent.buttons;
        expect(buttons.map(b => b.text)).toEqual(['Aceito', 'Não quero']);
        expect(buttons.every(b => b.type === 'QUICK_REPLY' && b.text.length <= 25)).toBe(true);
    });
    it('os botões apontam para o endereço do app configurado', () => {
        const byPurpose = (purpose: TemplatePurpose) =>
            DEFAULT_TEMPLATES.find(t => t.purpose === purpose)!.draft.buttons[0].url;
        expect(byPurpose('invitation')).toBe('https://kontal.test/convites');
        expect(byPurpose('charge')).toBe('https://kontal.test/pagar/{{1}}');
    });
    it('sem o endereço do app, não cria os templates que dependem de link', () => {
        expect(defaultTemplates(undefined).map(t => t.purpose)).toEqual([
            'consent',
            'reminder_due',
            'reminder_overdue',
            'title_created',
            'title_settled',
        ]);
    });
    it('o convite mapeia o e-mail do convidado', () => {
        const invitation = DEFAULT_TEMPLATES.find(t => t.purpose === 'invitation')!.draft;
        expect(invitation.variables?.[2]).toEqual({ source: 'RECIPIENT_EMAIL' });
    });
    it('o convite tem um botão de URL para a página de convites', () => {
        const invitation = DEFAULT_TEMPLATES.find(t => t.purpose === 'invitation')!.draft;
        expect(invitation.buttons).toHaveLength(1);
        expect(invitation.buttons[0]).toMatchObject({
            type: 'URL',
            text: expect.stringMatching(/.+/),
            url: expect.stringContaining('/convites'),
        });
    });
    it('a cobrança tem um botão de URL com variável de sufixo para o link de pagamento', () => {
        const charge = DEFAULT_TEMPLATES.find(t => t.purpose === 'charge')!.draft;
        expect(charge.buttons).toHaveLength(1);
        expect(charge.buttons[0]).toMatchObject({ type: 'URL' });
        expect(charge.buttons[0].url).toMatch(/\{\{1\}\}/);
    });
    it('são compatíveis com a própria finalidade quando aprovados', () => {
        DEFAULT_TEMPLATES.forEach((t, i) => {
            expect(compatibleTemplate(asMessageTemplate(i, 'APPROVED'), t.purpose, 'META')).toBe(
                true,
            );
            expect(compatibleTemplate(asMessageTemplate(i, 'PENDING'), t.purpose, 'META')).toBe(
                false,
            );
            expect(compatibleTemplate(asMessageTemplate(i, 'READY'), t.purpose, 'EVOLUTION')).toBe(
                true,
            );
        });
    });
});

describe('respostas automáticas padrão', () => {
    it('trazem o texto e o botão oposto de cada resposta', () => {
        expect(DEFAULT_AUTO_REPLIES.ACCEPTED.button).toBe('Parar lembretes');
        expect(DEFAULT_AUTO_REPLIES.REFUSED.button).toBe('Receber lembretes');
        expect(DEFAULT_AUTO_REPLIES.ACCEPTED.text).toContain('{{empresa}}');
        expect(DEFAULT_AUTO_REPLIES.REFUSED.text).toContain('{{nome}}');
        expect(DEFAULT_AUTO_REPLIES.ACCEPTED.button.length).toBeLessThanOrEqual(25);
    });
});
