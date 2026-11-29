import { describe, expect, it } from 'vitest';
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
    variables: [
        { source: 'REQUEST_TITLE' },
        { source: 'REQUEST_DETAIL' },
        { source: 'ACTION_LINK' },
    ],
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
it('completa a URL do botão de link com o caminho, no índice do botão', () => {
    const message = renderEvolutionTemplate(
        {
            ...template,
            buttons: [
                { type: 'URL', text: 'Pagar', url: 'https://k.test/{{1}}', link: 'PAYMENT_LINK' },
            ],
        },
        ['Ana', 'Título', 'Link'],
        [{ index: 0, text: 'pagar/x' }],
    );
    expect(message.buttons).toEqual([
        { type: 'URL', text: 'Pagar', url: 'https://k.test/pagar/x', link: 'PAYMENT_LINK' },
    ]);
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

describe('imagem de prévia do link', () => {
    const site: LocalMessageTemplate = {
        ...template,
        buttons: [
            { type: 'URL', text: 'Pagar', url: 'https://k.test/{{1}}', link: 'PAYMENT_LINK' },
        ],
    };
    const render = (t: LocalMessageTemplate, preview?: string) =>
        renderEvolutionTemplate(
            t,
            ['Ana', 'Título', 'Link'],
            [{ index: 0, text: 'pagar/x' }],
            preview,
        );
    const PREVIEW = 'https://k.test/og.png';

    it('template com botão de site leva a imagem de prévia, ligada por padrão', () => {
        expect(render(site, PREVIEW).previewImageUrl).toBe(PREVIEW);
        expect(render({ ...site, linkPreview: true }, PREVIEW).previewImageUrl).toBe(PREVIEW);
    });

    it('desligada no template, não leva imagem', () => {
        expect(render({ ...site, linkPreview: false }, PREVIEW).previewImageUrl).toBeUndefined();
    });

    it('sem botão de site, não leva imagem', () => {
        expect(
            renderEvolutionTemplate(template, ['Ana', 'Título', 'Link'], [], PREVIEW)
                .previewImageUrl,
        ).toBeUndefined();
    });

    it('a imagem do próprio template, no cabeçalho, vale mais que a prévia', () => {
        const withHeader: LocalMessageTemplate = {
            ...site,
            headerFormat: 'IMAGE',
            headerMedia: 'data:image/png;base64,YQ==',
        };
        const message = render(withHeader, PREVIEW);
        expect(message.media).toBeDefined();
        expect(message.previewImageUrl).toBeUndefined();
    });

    it('sem endereço de prévia configurado, não leva imagem', () => {
        expect(render(site).previewImageUrl).toBeUndefined();
    });
});
