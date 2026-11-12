import { templateDraftSchema } from './whatsapp-template.schemas.js';

const draft = (variables: unknown) => ({
    name: 'aviso',
    category: 'UTILITY',
    bodyText: 'Olá {{1}}',
    bodyExamples: ['Ana'],
    variables,
});

describe('mapeamento de variáveis do template', () => {
    it('aceita campo do Kontal com valor alternativo', () => {
        const parsed = templateDraftSchema.parse(
            draft([{ source: 'RECIPIENT_NAME', fallback: 'cliente' }]),
        );
        expect(parsed.variables).toEqual([{ source: 'RECIPIENT_NAME', fallback: 'cliente' }]);
    });
    it('exige o valor quando a origem é um texto fixo', () => {
        expect(
            templateDraftSchema.safeParse(draft([{ source: 'FIXED', value: '  ' }])).success,
        ).toBe(false);
        expect(
            templateDraftSchema.safeParse(
                draft([{ source: 'FIXED', value: 'https://kontal.test' }]),
            ).success,
        ).toBe(true);
    });
    it('recusa origem desconhecida e campos extras', () => {
        expect(templateDraftSchema.safeParse(draft([{ source: 'OUTRO' }])).success).toBe(false);
        expect(templateDraftSchema.safeParse(draft([{ source: 'MANUAL', extra: 1 }])).success).toBe(
            false,
        );
    });
});
