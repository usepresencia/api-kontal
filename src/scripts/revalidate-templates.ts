import 'reflect-metadata';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import {
    compatibleTemplate,
    type LinkField,
    type MessageTemplate,
    type TemplateDraft,
    type TemplatePurpose,
    type TemplateVariable,
} from '@/domain/whatsapp/whatsapp-template.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

/** Dados que a revalidação lê e grava. */
export interface TemplateRevalidationStore {
    connections(): Promise<{ id: string; companyId: string; provider: 'META' | 'EVOLUTION' }[]>;
    /** Templates locais da empresa, com o mapeamento das variáveis e os links dos botões. */
    templates(companyId: string): Promise<MessageTemplate[]>;
    bindings(connectionId: string): Promise<{ purpose: TemplatePurpose; templateId: string }[]>;
    bind(
        connectionId: string,
        binding: { purpose: TemplatePurpose; templateId: string; name: string; language: string },
    ): Promise<void>;
    unbind(connectionId: string, purpose: TemplatePurpose): Promise<void>;
}

export interface RevalidationResult {
    checked: number;
    bound: number;
    unbound: number;
    metaSkipped: number;
}

/**
 * Revalida os vínculos dos templates das conexões Evolution pelas regras atuais: remove os que
 * não atendem mais ao uso e vincula o template padrão de cada uso sem vínculo. Idempotente.
 * As conexões Meta são só contadas: o catálogo delas está na Meta e é revalidado no envio.
 */
export async function revalidateTemplates(deps: {
    store: TemplateRevalidationStore;
    webUrl: string | undefined;
    log: (message: string) => void;
}): Promise<RevalidationResult> {
    const { store, webUrl } = deps;
    const result: RevalidationResult = { checked: 0, bound: 0, unbound: 0, metaSkipped: 0 };
    const defaults = defaultTemplates(webUrl);
    for (const connection of await store.connections()) {
        if (connection.provider === 'META') {
            result.metaSkipped++;
            continue;
        }
        const templates = await store.templates(connection.companyId);
        result.checked += templates.length;
        const kept = new Set<TemplatePurpose>();
        for (const binding of await store.bindings(connection.id)) {
            const template = templates.find(t => t.id === binding.templateId);
            if (template && compatibleTemplate(template, binding.purpose, 'EVOLUTION')) {
                kept.add(binding.purpose);
                continue;
            }
            await store.unbind(connection.id, binding.purpose);
            result.unbound++;
        }
        for (const { purpose, draft } of defaults) {
            if (kept.has(purpose)) continue;
            const template = templates.find(t => t.name === draft.name);
            if (!template || !compatibleTemplate(template, purpose, 'EVOLUTION')) continue;
            await store.bind(connection.id, {
                purpose,
                templateId: template.id,
                name: template.name,
                language: template.language,
            });
            kept.add(purpose);
            result.bound++;
        }
    }
    return result;
}

/** Store da revalidação sobre o Prisma. */
export function prismaRevalidationStore(db: PrismaService): TemplateRevalidationStore {
    return {
        connections: () =>
            db.whatsAppConnection.findMany({
                select: { id: true, companyId: true, provider: true },
            }),
        templates: async companyId => {
            const [rows, variables, links] = await Promise.all([
                db.whatsAppLocalTemplate.findMany({
                    where: { companyId },
                    select: { id: true, name: true, language: true, content: true },
                }),
                db.whatsAppTemplateVariable.findMany({
                    where: { companyId },
                    orderBy: { position: 'asc' },
                    select: { templateId: true, source: true, value: true, fallback: true },
                }),
                db.whatsAppTemplateButtonLink.findMany({
                    where: { companyId },
                    select: { templateId: true, buttonIndex: true, source: true },
                }),
            ]);
            return rows.map(row => {
                const content = row.content as unknown as TemplateDraft;
                return {
                    id: row.id,
                    name: row.name,
                    language: row.language,
                    category: content.category,
                    status: 'READY',
                    bodyText: content.bodyText,
                    headerFormat: content.header?.format ?? null,
                    headerText: content.header?.text ?? null,
                    footerText: content.footerText ?? null,
                    buttons: content.buttons.map((button, index) => {
                        const link = links.find(
                            l => l.templateId === row.id && l.buttonIndex === index,
                        );
                        return link ? { ...button, link: link.source as LinkField } : button;
                    }),
                    variables: variables
                        .filter(v => v.templateId === row.id)
                        .map(({ source, value, fallback }) => ({
                            source,
                            value,
                            fallback,
                        })) as TemplateVariable[],
                };
            });
        },
        bindings: async connectionId =>
            (
                await db.whatsAppTemplateBinding.findMany({
                    where: { connectionId },
                    select: { purpose: true, templateId: true },
                })
            ).map(b => ({ purpose: b.purpose as TemplatePurpose, templateId: b.templateId })),
        bind: async (connectionId, binding) => {
            await db.whatsAppTemplateBinding.upsert({
                where: { connectionId_purpose: { connectionId, purpose: binding.purpose } },
                create: { connectionId, ...binding },
                update: binding,
            });
        },
        unbind: async (connectionId, purpose) => {
            await db.whatsAppTemplateBinding.delete({
                where: { connectionId_purpose: { connectionId, purpose } },
            });
        },
    };
}

/** Roda a revalidação com o banco do ambiente, sem subir a aplicação. */
async function main(): Promise<void> {
    const config = {
        get: (key: string) => (key === 'PG_POOL_MAX' ? 2 : process.env[key]),
    } as unknown as ConfigService<Env, true>;
    const db = new PrismaService(config);
    try {
        const result = await revalidateTemplates({
            store: prismaRevalidationStore(db),
            webUrl: process.env.KONTAL_WEB_URL || undefined,
            log: message => console.log(`[revalidate-templates] ${message}`),
        });
        console.log(`[revalidate-templates] ${JSON.stringify(result)}`);
    } finally {
        await db.$disconnect();
    }
}

if (process.argv[1]?.endsWith('revalidate-templates.js')) {
    main().catch((error: unknown) => {
        console.error('[revalidate-templates] falhou:', error);
        process.exitCode = 1;
    });
}
