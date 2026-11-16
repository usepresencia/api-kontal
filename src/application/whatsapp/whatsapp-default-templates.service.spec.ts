import { describe, expect, it, vi } from 'vitest';
import { defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import type { IWhatsAppAutoReplyRepository } from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import {
    templateNamespace,
    type MessageTemplate,
    type TemplateBinding,
    type TemplateDraft,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const NS = templateNamespace(COMPANY);
const WEB_URL = 'https://kontal.test';
const DEFAULT_TEMPLATES = defaultTemplates(WEB_URL);

function remote(draft: TemplateDraft, status: string, namespaced: boolean): MessageTemplate {
    return {
        id: `id-${draft.name}`,
        name: namespaced ? NS + draft.name : draft.name,
        language: draft.language,
        category: draft.category,
        status,
        bodyText: draft.bodyText,
        headerFormat: null,
        headerText: null,
        footerText: null,
        buttons: draft.buttons,
        variables: draft.variables,
    };
}

function setup(options: {
    provider: 'META' | 'EVOLUTION';
    existing?: MessageTemplate[];
    rejectName?: string;
}) {
    const catalog = { templates: [...(options.existing ?? [])] };
    const bound: TemplateBinding[] = [];
    const saved: TemplateDraft[] = [];
    const catalogs = {
        catalog: vi.fn(async () => ({
            row: { id: 'conn', provider: options.provider },
            templates: catalog.templates,
        })),
    };
    const templates = {
        save: vi.fn(async (_company: string, draft: TemplateDraft) => {
            if (draft.name === options.rejectName) throw new Error('rejeitado pela Meta');
            saved.push(draft);
            const ready = options.provider === 'EVOLUTION' ? 'READY' : 'PENDING';
            catalog.templates.push(remote(draft, ready, options.provider === 'META'));
            return { id: `id-${draft.name}`, status: ready };
        }),
        bind: vi.fn(async (_company: string, purpose: string, id: string | null) => {
            const template = catalog.templates.find(t => t.id === id)!;
            bound.push({
                purpose: purpose as never,
                templateId: id!,
                name: template.name,
                language: template.language,
            });
        }),
    };
    const repository = { bindings: vi.fn(async () => bound) };
    const replies: IWhatsAppAutoReplyRepository = {
        find: vi.fn(),
        seedMissing: vi.fn(async () => undefined),
        save: vi.fn(async () => undefined),
    };
    const service = new WhatsAppDefaultTemplatesService(
        catalogs as never,
        templates as never,
        repository as never,
        replies,
        { get: () => WEB_URL } as never,
    );
    return { service, templates, replies, saved, bound, catalog };
}

describe('WhatsAppDefaultTemplatesService.provision', () => {
    it('Meta: submete os cinco templates com nome e idioma padrão e ainda não vincula', async () => {
        const { service, templates, saved, bound } = setup({ provider: 'META' });
        await service.provision(COMPANY);
        expect(templates.save).toHaveBeenCalledTimes(DEFAULT_TEMPLATES.length);
        expect(saved.map(d => d.name)).toEqual(DEFAULT_TEMPLATES.map(t => t.draft.name));
        expect(saved.every(d => d.language === 'pt_BR')).toBe(true);
        expect(bound).toHaveLength(0);
    });

    it('rodar duas vezes não submete novamente', async () => {
        const { service, templates } = setup({ provider: 'META' });
        await service.provision(COMPANY);
        await service.provision(COMPANY);
        expect(templates.save).toHaveBeenCalledTimes(DEFAULT_TEMPLATES.length);
    });

    it('não sobrescreve o template que a empresa já tem com o mesmo nome', async () => {
        const first = DEFAULT_TEMPLATES[0].draft;
        const { service, templates } = setup({
            provider: 'META',
            existing: [remote({ ...first, bodyText: 'Texto editado pelo dono' }, 'APPROVED', true)],
        });
        await service.provision(COMPANY);
        expect(templates.save).toHaveBeenCalledTimes(DEFAULT_TEMPLATES.length - 1);
    });

    it('Evolution: cria locais e vincula todas as finalidades', async () => {
        const { service, bound } = setup({ provider: 'EVOLUTION' });
        await service.provision(COMPANY);
        expect(bound.map(b => b.purpose)).toEqual(DEFAULT_TEMPLATES.map(t => t.purpose));
    });

    it('Meta: vincula só o que já foi aprovado', async () => {
        const consent = DEFAULT_TEMPLATES.find(t => t.purpose === 'consent')!;
        const due = DEFAULT_TEMPLATES.find(t => t.purpose === 'reminder_due')!;
        const { service, bound } = setup({
            provider: 'META',
            existing: [remote(consent.draft, 'APPROVED', true), remote(due.draft, 'PENDING', true)],
        });
        await service.provision(COMPANY);
        expect(bound.map(b => b.purpose)).toEqual(['consent']);
    });

    it('rejeição de um template não impede os outros nem vincula o rejeitado', async () => {
        const { service, templates, bound } = setup({
            provider: 'EVOLUTION',
            rejectName: 'kontal_consentimento',
        });
        await service.provision(COMPANY);
        expect(templates.save).toHaveBeenCalledTimes(DEFAULT_TEMPLATES.length);
        expect(bound.map(b => b.purpose)).toEqual(
            DEFAULT_TEMPLATES.map(t => t.purpose).filter(purpose => purpose !== 'consent'),
        );
    });

    it('semeia as respostas automáticas sem sobrescrever edições', async () => {
        const { service, replies } = setup({ provider: 'EVOLUTION' });
        await service.provision(COMPANY);
        expect(replies.seedMissing).toHaveBeenCalledWith(
            COMPANY,
            expect.objectContaining({ ACCEPTED: expect.any(Object), REFUSED: expect.any(Object) }),
        );
    });
});
