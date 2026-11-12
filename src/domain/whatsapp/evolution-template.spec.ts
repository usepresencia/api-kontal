import {
    compatibleTemplate,
    renderEvolutionTemplate,
    validateEvolutionDraft,
    type LocalMessageTemplate,
    type TemplateDraft,
} from './whatsapp-template.js';

const template: LocalMessageTemplate = {
    id: 'local-id',
    name: 'notificacao',
    language: 'pt_BR',
    category: 'UTILITY',
    status: 'READY',
    bodyText: 'Olá {{1}}, {{1}}. {{2}}: {{3}}',
    headerFormat: null,
    headerText: null,
    footerText: null,
    buttons: [],
    headerMedia: null,
};
const draft: TemplateDraft = {
    name: 'modelo',
    language: 'pt_BR',
    category: 'UTILITY',
    bodyText: 'Mensagem',
    bodyExamples: [],
    buttons: [],
};

it('separa disponibilidade local da aprovação da Meta', () => {
    expect(compatibleTemplate(template, 'notification', 'EVOLUTION')).toBe(true);
    expect(compatibleTemplate(template, 'notification', 'META')).toBe(false);
    expect(
        compatibleTemplate({ ...template, status: 'APPROVED' }, 'notification', 'EVOLUTION'),
    ).toBe(false);
});
it('substitui variáveis repetidas sem interpretar marcadores inseridos nos valores', () => {
    const message = renderEvolutionTemplate(template, ['{{2}}', '$&', 'https://app.test']);
    expect(message.body).toBe('Olá {{2}}, {{2}}. $&: https://app.test');
    expect(() => renderEvolutionTemplate(template, ['Ana'])).toThrow('incompletos');
});
it('não envia um template com cabeçalho de mídia perdido como se fosse somente texto', () => {
    expect(() =>
        renderEvolutionTemplate({ ...template, headerFormat: 'IMAGE' }, ['Ana', 'Título', 'Link']),
    ).toThrow('Mídia');
});
it('recusa mistura de respostas com CTA e os limites que a Evolution rejeita', () => {
    expect(
        validateEvolutionDraft({
            ...draft,
            buttons: [
                { type: 'QUICK_REPLY', text: 'Sim' },
                { type: 'URL', text: 'Abrir', url: 'https://app.test' },
            ],
        }),
    ).toContain('sem misturar');
    expect(
        validateEvolutionDraft({
            ...draft,
            buttons: Array.from({ length: 4 }, () => ({ type: 'QUICK_REPLY', text: 'Sim' })),
        }),
    ).toContain('três');
    expect(
        validateEvolutionDraft({
            ...draft,
            header: { format: 'VIDEO', mediaId: 'media' },
            buttons: [{ type: 'QUICK_REPLY', text: 'Sim' }],
        }),
    ).toContain('remova os botões');
});
