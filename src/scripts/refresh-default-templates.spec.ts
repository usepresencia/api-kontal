import { describe, expect, it } from 'vitest';
import { defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import type { TemplateDraft } from '@/domain/whatsapp/whatsapp-template.js';
import { refreshDefaultTemplates, type DefaultTemplateStore } from './refresh-default-templates.js';

const WEB = 'https://kontal.test';
const OLD_REMINDER = 'Olá, {{1}}! O título {{2}} no valor de {{3}} vence em {{4}}.';

const draft = (name: string, bodyText: string, patch: Partial<TemplateDraft> = {}) =>
    ({
        name,
        language: 'pt_BR',
        category: 'UTILITY',
        bodyText,
        bodyExamples: [],
        buttons: [],
        ...patch,
    }) as TemplateDraft;

function memoryStore(rows: { id: string; name: string; content: TemplateDraft }[]) {
    const markers = new Set<string>();
    const updated: { id: string; content: TemplateDraft; links: unknown }[] = [];
    const created: { draft: TemplateDraft; links: unknown[] }[] = [];
    const store: DefaultTemplateStore = {
        hasRun: async name => markers.has(name),
        markRun: async name => void markers.add(name),
        evolutionCompanies: async () => ['company'],
        templates: async () => rows,
        updateTemplate: async (_c, id, content, _v, links) =>
            void updated.push({ id, content, links }),
        createTemplate: async (_c, d, _v, links) => void created.push({ draft: d, links }),
    };
    return { store, updated, created };
}

const run = (store: DefaultTemplateStore) =>
    refreshDefaultTemplates({ store, webUrl: WEB, log: () => undefined });

describe('atualização dos templates padrão', () => {
    it('troca o corpo do padrão que a empresa não editou e mantém os botões dela', async () => {
        const button = { type: 'URL' as const, text: 'Pagar', url: `${WEB}/{{1}}`, link: 'PAYMENT_LINK' as const };
        const { store, updated } = memoryStore([
            { id: 't1', name: 'kontal_lembrete_vencimento', content: draft('kontal_lembrete_vencimento', OLD_REMINDER, { buttons: [button] }) },
        ]);
        await run(store);
        const expected = defaultTemplates(WEB).find(d => d.draft.name === 'kontal_lembrete_vencimento')!.draft;
        expect(updated).toHaveLength(1);
        expect(updated[0].content.bodyText).toBe(expected.bodyText);
        expect(updated[0].content.variables).toEqual(expected.variables);
        expect(updated[0].content.buttons).toEqual([button]);
        expect(updated[0].links).toBeNull();
    });

    it('o padrão intacto sem botão ganha o botão do padrão, com o link do app', async () => {
        const { store, updated } = memoryStore([
            {
                id: 't1',
                name: 'kontal_lembrete_vencimento',
                content: draft('kontal_lembrete_vencimento', OLD_REMINDER),
            },
        ]);
        await run(store);
        expect(updated[0].content.buttons).toEqual([
            { type: 'URL', text: 'Pagar agora', link: 'PAYMENT_LINK', url: `${WEB}/{{1}}` },
        ]);
        expect(updated[0].links).toEqual([{ buttonIndex: 0, source: 'PAYMENT_LINK' }]);
    });

    it('não toca no template que a empresa editou', async () => {
        const { store, updated } = memoryStore([
            { id: 't1', name: 'kontal_lembrete_vencimento', content: draft('kontal_lembrete_vencimento', 'Meu texto {{1}}') },
        ]);
        await run(store);
        expect(updated).toEqual([]);
    });

    it('cria os padrões que faltam, como os avisos aos membros, com o link do app nos botões', async () => {
        const { store, created } = memoryStore([]);
        await run(store);
        expect(created.map(c => c.draft.name)).toEqual(defaultTemplates(WEB).map(d => d.draft.name));
        const charge = created.find(c => c.draft.name === 'kontal_cobranca')!;
        expect(charge.draft.buttons[0].url).toBe(`${WEB}/{{1}}`);
        expect(charge.links).toEqual([{ buttonIndex: 0, source: 'PAYMENT_LINK' }]);
    });

    it('roda uma única vez', async () => {
        const { store, created } = memoryStore([]);
        await run(store);
        await run(store);
        expect(created).toHaveLength(defaultTemplates(WEB).length);
    });
});
