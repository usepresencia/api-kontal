import 'reflect-metadata';
import type { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { Env } from '@/config/env.schema.js';
import { defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import {
    appLinkUrl,
    type LinkField,
    type TemplateDraft,
    type TemplateVariable,
} from '@/domain/whatsapp/whatsapp-template.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

type LocalTemplateRow = { id: string; name: string; content: TemplateDraft };
type ButtonLink = { buttonIndex: number; source: LinkField };

/** Dados que a atualização lê e grava. */
export interface DefaultTemplateStore {
    /** Indica se a atualização de nome informado já rodou neste banco. */
    hasRun(name: string): Promise<boolean>;
    markRun(name: string): Promise<void>;
    /** Empresas com WhatsApp pela Evolution, cujos templates ficam no Kontal. */
    evolutionCompanies(): Promise<string[]>;
    templates(companyId: string): Promise<LocalTemplateRow[]>;
    /** Grava o conteúdo e as variáveis; os links dos botões só quando informados. */
    updateTemplate(
        companyId: string,
        id: string,
        content: TemplateDraft,
        variables: TemplateVariable[],
        links: ButtonLink[] | null,
    ): Promise<void>;
    createTemplate(
        companyId: string,
        draft: TemplateDraft,
        variables: TemplateVariable[],
        links: ButtonLink[],
    ): Promise<void>;
}

interface RefreshResult {
    updated: number;
    created: number;
}

/**
 * Atualização que roda uma única vez: o formato com título e lista, e os avisos aos membros. A v2
 * cria também o aviso de movimentação pendente nos bancos onde a v1 já rodou; o que a empresa
 * editou não é tocado.
 */
const REFRESH = 'refresh-default-templates:v2';

/** Corpo dos templates padrão antes desta versão; só o corpo intacto é trocado pelo novo. */
const PREVIOUS_BODIES: Record<string, string> = {
    kontal_convite_usuario:
        'Olá, {{1}}! Você foi convidado para acessar {{2}} no Kontal. Entre com o e-mail {{3}} e clique no botão abaixo para aceitar.',
    kontal_consentimento:
        'Olá, {{1}}! Aqui é {{2}} da {{3}}. Podemos te enviar lembretes e avisos de pagamento por este WhatsApp? Você pode mudar de ideia quando quiser.',
    kontal_lembrete_vencimento: 'Olá, {{1}}! O título {{2}} no valor de {{3}} vence em {{4}}.',
    kontal_aviso_atraso: 'Olá, {{1}}! O título {{2}} no valor de {{3}} venceu em {{4}}.',
    kontal_titulo_criado:
        'Olá, {{1}}! Registramos o título {{2}} no valor de {{3}}, com vencimento em {{4}}.',
    kontal_pagamento_confirmado:
        'Olá, {{1}}! Confirmamos o pagamento do título {{2}} no valor de {{3}} em {{4}}.',
    kontal_cobranca:
        'Olá, {{1}}! Segue o aviso de {{2}}, no valor de {{3}}, com vencimento em {{4}}. Clique no botão abaixo para pagar.',
};

/** Links do Kontal que preenchem os botões de site, pela posição do botão. */
const buttonLinks = (buttons: TemplateDraft['buttons']): ButtonLink[] =>
    buttons.flatMap((button, buttonIndex) =>
        button.type === 'URL' && button.link ? [{ buttonIndex, source: button.link }] : [],
    );

/**
 * Leva os templates padrão das empresas conectadas pela Evolution ao formato atual: troca o corpo
 * dos que a empresa não editou e dá a eles os botões do padrão quando não têm nenhum, mantendo os
 * que a empresa pôs; cria os padrões que faltam, como os avisos aos membros. Roda uma única vez; o
 * vínculo dos novos usos fica com a revalidação.
 */
export async function refreshDefaultTemplates(deps: {
    store: DefaultTemplateStore;
    webUrl: string | undefined;
    log: (message: string) => void;
}): Promise<RefreshResult> {
    const { store, webUrl, log } = deps;
    const result: RefreshResult = { updated: 0, created: 0 };
    if (await store.hasRun(REFRESH)) return result;
    const defaults = defaultTemplates(webUrl);
    for (const companyId of await store.evolutionCompanies()) {
        const existing = new Map((await store.templates(companyId)).map(t => [t.name, t]));
        for (const { draft } of defaults) {
            const variables = draft.variables ?? [];
            const buttons = draft.buttons.map(button =>
                button.type === 'URL' && webUrl ? { ...button, url: appLinkUrl(webUrl) } : button,
            );
            const row = existing.get(draft.name);
            if (!row) {
                await store.createTemplate(
                    companyId,
                    { ...draft, buttons },
                    variables,
                    buttonLinks(buttons),
                );
                log(`empresa ${companyId}: criado o template ${draft.name}`);
                result.created++;
                continue;
            }
            if (row.content.bodyText !== PREVIOUS_BODIES[draft.name]) continue;
            const ownButtons = row.content.buttons.length > 0;
            await store.updateTemplate(
                companyId,
                row.id,
                {
                    ...row.content,
                    bodyText: draft.bodyText,
                    bodyExamples: draft.bodyExamples,
                    variables,
                    buttons: ownButtons ? row.content.buttons : buttons,
                },
                variables,
                ownButtons ? null : buttonLinks(buttons),
            );
            log(`empresa ${companyId}: atualizado o template ${draft.name}`);
            result.updated++;
        }
    }
    await store.markRun(REFRESH);
    return result;
}

/** Store da atualização sobre o Prisma. */
function prismaDefaultTemplateStore(db: PrismaService): DefaultTemplateStore {
    const variableRows = (companyId: string, templateId: string, variables: TemplateVariable[]) =>
        variables.map((variable, index) => ({
            companyId,
            templateId,
            position: index + 1,
            source: variable.source,
            value: variable.value ?? null,
            fallback: variable.fallback ?? null,
        }));
    return {
        hasRun: async name => (await db.scriptRun.count({ where: { name } })) > 0,
        markRun: async name => {
            await db.scriptRun.upsert({ where: { name }, create: { name }, update: {} });
        },
        evolutionCompanies: async () =>
            (
                await db.whatsAppConnection.findMany({
                    where: { provider: 'EVOLUTION' },
                    select: { companyId: true },
                })
            ).map(row => row.companyId),
        templates: async companyId =>
            (
                await db.whatsAppLocalTemplate.findMany({
                    where: { companyId },
                    select: { id: true, name: true, content: true },
                })
            ).map(row => ({ ...row, content: row.content as unknown as TemplateDraft })),
        updateTemplate: async (companyId, id, content, variables, links) => {
            await db.$transaction([
                db.whatsAppLocalTemplate.update({
                    where: { id },
                    data: { content: content as unknown as Prisma.InputJsonValue },
                }),
                db.whatsAppTemplateVariable.deleteMany({ where: { companyId, templateId: id } }),
                db.whatsAppTemplateVariable.createMany({
                    data: variableRows(companyId, id, variables),
                }),
                ...(links
                    ? [
                          db.whatsAppTemplateButtonLink.deleteMany({
                              where: { companyId, templateId: id },
                          }),
                          db.whatsAppTemplateButtonLink.createMany({
                              data: links.map(link => ({ companyId, templateId: id, ...link })),
                          }),
                      ]
                    : []),
            ]);
        },
        createTemplate: async (companyId, draft, variables, links) => {
            await db.$transaction(async tx => {
                const { id } = await tx.whatsAppLocalTemplate.create({
                    data: {
                        companyId,
                        name: draft.name,
                        language: draft.language,
                        content: draft as unknown as Prisma.InputJsonValue,
                    },
                });
                await tx.whatsAppTemplateVariable.createMany({
                    data: variableRows(companyId, id, variables),
                });
                await tx.whatsAppTemplateButtonLink.createMany({
                    data: links.map(link => ({ companyId, templateId: id, ...link })),
                });
            });
        },
    };
}

/** Roda a atualização com o banco do ambiente, sem subir a aplicação. */
async function main(): Promise<void> {
    const config = {
        get: (key: string) => (key === 'PG_POOL_MAX' ? 2 : process.env[key]),
    } as unknown as ConfigService<Env, true>;
    const db = new PrismaService(config);
    try {
        const result = await refreshDefaultTemplates({
            store: prismaDefaultTemplateStore(db),
            webUrl: process.env.KONTAL_WEB_URL || undefined,
            log: message => console.log(`[refresh-default-templates] ${message}`),
        });
        console.log(`[refresh-default-templates] ${JSON.stringify(result)}`);
    } finally {
        await db.$disconnect();
    }
}

if (process.argv[1]?.endsWith('refresh-default-templates.js')) {
    main().catch((error: unknown) => {
        console.error('[refresh-default-templates] falhou:', error);
        process.exitCode = 1;
    });
}
