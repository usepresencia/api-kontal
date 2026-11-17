import { hashInvitationToken } from '@/domain/invitations/invitation-token.js';
import type { TemplateDraft, TemplateVariable } from '@/domain/whatsapp/whatsapp-template.js';
import { migrateTemplateLinks, type TemplateLinkStore } from './migrate-template-links.js';

const WEB = 'https://kontal.test';

function memoryStore() {
    const templates = new Map<
        string,
        { id: string; companyId: string; name: string; language: string; content: TemplateDraft }
    >();
    const variables = new Map<string, TemplateVariable[]>();
    const links = new Map<
        string,
        { buttonIndex: number; source: 'ACTION_LINK' | 'PAYMENT_LINK' }[]
    >();
    const bindings = [
        { connectionId: 'conn', companyId: 'c1', purpose: 'invitation', templateId: 't-convite' },
        { connectionId: 'conn', companyId: 'c1', purpose: 'notification', templateId: 't-aviso' },
    ];
    const invitations = new Map<string, { claimTokenHash: string | null }>([
        ['i-sem', { claimTokenHash: null }],
        ['i-com', { claimTokenHash: 'h-existente' }],
    ]);
    const base = { language: 'pt_BR', category: 'UTILITY' as const, bodyExamples: [] };
    templates.set('t-convite', {
        id: 't-convite',
        companyId: 'c1',
        name: 'kontal_convite_usuario',
        language: 'pt_BR',
        content: {
            ...base,
            name: 'kontal_convite_usuario',
            bodyText:
                'Olá, {{1}}! Você foi convidado para acessar {{2}} no Kontal. Entre com o e-mail {{3}} e clique no botão abaixo para aceitar.',
            buttons: [
                { type: 'URL', text: 'Aceitar convite', url: 'https://app.kontal.com.br/convites' },
            ],
        },
    });
    templates.set('t-cobranca', {
        id: 't-cobranca',
        companyId: 'c1',
        name: 'kontal_cobranca',
        language: 'pt_BR',
        content: {
            ...base,
            name: 'kontal_cobranca',
            bodyText:
                'Olá, {{1}}! Segue o aviso de {{2}}, no valor de {{3}}, com vencimento em {{4}}. Clique no botão abaixo para pagar.',
            buttons: [{ type: 'URL', text: 'Pagar agora', url: 'https://kontal.test/pagar/{{1}}' }],
        },
    });
    templates.set('t-aviso', {
        id: 't-aviso',
        companyId: 'c1',
        name: 'aviso_personalizado',
        language: 'pt_BR',
        content: {
            ...base,
            name: 'aviso_personalizado',
            bodyText: 'Aviso: {{1}}',
            buttons: [{ type: 'URL', text: 'Abrir', url: 'https://outro.test' }],
        },
    });
    variables.set('t-convite', [
        { source: 'RECIPIENT_NAME' },
        { source: 'COMPANY_NAME' },
        { source: 'MANUAL' },
    ]);
    variables.set('t-aviso', [{ source: 'MANUAL' }]);
    const store: TemplateLinkStore = {
        localTemplates: async () => [...templates.values()].map(t => structuredClone(t)),
        updateLocalTemplate: async (id, content) => {
            templates.get(id)!.content = structuredClone(content);
        },
        variables: async (_, id) => structuredClone(variables.get(id) ?? []),
        saveVariables: async (_, id, value) => void variables.set(id, structuredClone(value)),
        buttonLinks: async (_, id) => structuredClone(links.get(id) ?? []),
        saveButtonLinks: async (_, id, value) => void links.set(id, structuredClone(value)),
        evolutionBindings: async () => bindings.map(b => ({ ...b })) as never,
        removeBinding: async (connectionId, purpose) => {
            const index = bindings.findIndex(
                b => b.connectionId === connectionId && b.purpose === purpose,
            );
            bindings.splice(index, 1);
        },
        pendingInvitationsWithoutToken: async () =>
            [...invitations].filter(([, i]) => !i.claimTokenHash).map(([id]) => ({ id })),
        setInvitationToken: async (id, hash) => {
            invitations.get(id)!.claimTokenHash = hash;
        },
    };
    return { store, templates, variables, links, bindings, invitations };
}

const cipher = { encrypt: (value: string, context: string) => `${value}|${context}` };

it('leva templates, vínculos e convites ao formato novo e não muda nada na segunda vez', async () => {
    const memory = memoryStore();
    const deps = {
        store: memory.store,
        cipher: cipher as never,
        webUrl: WEB,
        log: () => undefined,
    };

    expect(await migrateTemplateLinks(deps)).toEqual({
        templates: 2,
        removedButtons: 1,
        unbound: 1,
        invitations: 1,
    });
    expect(memory.templates.get('t-convite')!.content.buttons).toEqual([
        {
            type: 'URL',
            text: 'Aceitar convite',
            url: 'https://kontal.test/{{1}}',
            link: 'ACTION_LINK',
        },
    ]);
    expect(memory.links.get('t-cobranca')).toEqual([{ buttonIndex: 0, source: 'PAYMENT_LINK' }]);
    expect(memory.variables.get('t-convite')?.[2]).toEqual({ source: 'RECIPIENT_EMAIL' });
    expect(memory.templates.get('t-aviso')!.content.buttons).toEqual([]);
    expect(memory.bindings.map(b => b.purpose)).toEqual(['invitation']);
    const hash = memory.invitations.get('i-sem')!.claimTokenHash;
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(memory.invitations.get('i-com')!.claimTokenHash).toBe('h-existente');

    expect(await migrateTemplateLinks(deps)).toEqual({
        templates: 0,
        removedButtons: 0,
        unbound: 0,
        invitations: 0,
    });
    expect(memory.invitations.get('i-sem')!.claimTokenHash).toBe(hash);
    expect(hashInvitationToken('x')).not.toBe(hash);
});

it('sem o endereço do app, só gera os tokens dos convites', async () => {
    const memory = memoryStore();
    const log = vi.fn();
    expect(
        await migrateTemplateLinks({
            store: memory.store,
            cipher: cipher as never,
            webUrl: undefined,
            log,
        }),
    ).toEqual({ templates: 0, removedButtons: 0, unbound: 0, invitations: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('KONTAL_WEB_URL'));
});

it('o link vai para a posição nova do botão quando outro botão é removido', async () => {
    const memory = memoryStore();
    memory.templates.get('t-aviso')!.content.buttons = [
        { type: 'URL', text: 'Externo', url: 'https://outro.test' },
        { type: 'URL', text: 'Abrir', url: 'https://kontal.test/{{1}}', link: 'ACTION_LINK' },
    ];
    await migrateTemplateLinks({
        store: memory.store,
        cipher: cipher as never,
        webUrl: WEB,
        log: () => undefined,
    });
    expect(memory.templates.get('t-aviso')!.content.buttons).toHaveLength(1);
    expect(memory.links.get('t-aviso')).toEqual([{ buttonIndex: 0, source: 'ACTION_LINK' }]);
});

it('template padrão sem nenhum mapeamento ganha o mapeamento padrão', async () => {
    const memory = memoryStore();
    memory.variables.delete('t-convite');
    await migrateTemplateLinks({
        store: memory.store,
        cipher: cipher as never,
        webUrl: WEB,
        log: () => undefined,
    });
    expect(memory.variables.get('t-convite')).toEqual([
        { source: 'RECIPIENT_NAME' },
        { source: 'COMPANY_NAME' },
        { source: 'RECIPIENT_EMAIL' },
    ]);
});
