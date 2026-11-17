import type { MessageTemplate, TemplatePurpose } from '@/domain/whatsapp/whatsapp-template.js';
import { revalidateTemplates, type TemplateRevalidationStore } from './revalidate-templates.js';

const template = (patch: Partial<MessageTemplate>): MessageTemplate => ({
    id: 't-criado',
    name: 'kontal_titulo_criado',
    language: 'pt_BR',
    category: 'UTILITY',
    status: 'READY',
    bodyText: 'Olá {{1}}',
    headerFormat: null,
    headerText: null,
    footerText: null,
    buttons: [],
    variables: [{ source: 'RECIPIENT_NAME' }],
    ...patch,
});

function memoryStore(
    connections: { id: string; companyId: string; provider: 'META' | 'EVOLUTION' }[],
    templates: MessageTemplate[],
    initial: { connectionId: string; purpose: TemplatePurpose; templateId: string }[],
) {
    let bindings = [...initial];
    const markers = new Set<string>();
    const store: TemplateRevalidationStore = {
        hasRun: async name => markers.has(name),
        markRun: async name => void markers.add(name),
        connections: async () => connections,
        templates: async () => templates,
        bindings: async connectionId =>
            bindings
                .filter(b => b.connectionId === connectionId)
                .map(({ purpose, templateId }) => ({ purpose, templateId })),
        bind: async (connectionId, binding) => {
            bindings = [
                ...bindings.filter(
                    b => !(b.connectionId === connectionId && b.purpose === binding.purpose),
                ),
                { connectionId, purpose: binding.purpose, templateId: binding.templateId },
            ];
        },
        unbind: async (connectionId, purpose) => {
            bindings = bindings.filter(
                b => !(b.connectionId === connectionId && b.purpose === purpose),
            );
        },
    };
    return { store, bindings: () => bindings };
}
const evolution = [{ id: 'conn', companyId: 'c1', provider: 'EVOLUTION' as const }];
const logs: string[] = [];
const run = (store: TemplateRevalidationStore) =>
    revalidateTemplates({ store, webUrl: 'https://kontal.test', log: line => logs.push(line) });

it('vincula o título criado com botão de pagamento ao uso "título criado"', async () => {
    const created = template({
        buttons: [
            { type: 'URL', text: 'Pagar', url: 'https://kontal.test/{{1}}', link: 'PAYMENT_LINK' },
        ],
    });
    const { store, bindings } = memoryStore(evolution, [created], []);
    expect(await run(store)).toMatchObject({ bound: 1, unbound: 0 });
    expect(bindings()).toEqual([
        { connectionId: 'conn', purpose: 'title_created', templateId: 't-criado' },
    ]);
});

it('remove o vínculo de consentimento cujo template perdeu os botões', async () => {
    const consent = template({ id: 't-cons', name: 'kontal_consentimento' });
    const { store, bindings } = memoryStore(
        evolution,
        [consent],
        [{ connectionId: 'conn', purpose: 'consent', templateId: 't-cons' }],
    );
    expect(await run(store)).toMatchObject({ unbound: 1 });
    expect(bindings()).toEqual([]);
});

it('rodar duas vezes não muda nada na segunda', async () => {
    const { store } = memoryStore(evolution, [template({})], []);
    await run(store);
    expect(await run(store)).toMatchObject({ bound: 0, unbound: 0 });
});

it('conexão Meta é pulada e contada', async () => {
    const { store, bindings } = memoryStore(
        [{ id: 'meta', companyId: 'c2', provider: 'META' }],
        [template({})],
        [],
    );
    expect(await run(store)).toEqual({ checked: 0, bound: 0, unbound: 0, metaSkipped: 1 });
    expect(bindings()).toEqual([]);
});

it('vincula os padrões uma vez só: um uso desmarcado depois não volta no deploy seguinte', async () => {
    const { store, bindings } = memoryStore(evolution, [template({})], []);
    await run(store);
    await store.unbind('conn', 'title_created');
    expect(await run(store)).toMatchObject({ bound: 0 });
    expect(bindings()).toEqual([]);
});

it('loga cada vínculo criado ou removido, com conexão, uso e template', async () => {
    logs.length = 0;
    const consent = template({ id: 't-cons', name: 'kontal_consentimento' });
    const { store } = memoryStore(
        evolution,
        [template({}), consent],
        [{ connectionId: 'conn', purpose: 'consent', templateId: 't-cons' }],
    );
    await run(store);
    expect(logs).toEqual([
        'conexão conn: removido o uso consent do template kontal_consentimento',
        'conexão conn: vinculado o uso title_created ao template kontal_titulo_criado',
    ]);
});
