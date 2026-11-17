import 'reflect-metadata';
import type { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { Env } from '@/config/env.schema.js';
import { newInvitationToken } from '@/domain/invitations/invitation-token.js';
import { defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import {
    appLinkUrl,
    compatibleTemplate,
    type LinkField,
    type TemplateDraft,
    type TemplatePurpose,
    type TemplateVariable,
} from '@/domain/whatsapp/whatsapp-template.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';

type ButtonLink = { buttonIndex: number; source: LinkField };
type LocalTemplateRow = {
    id: string;
    companyId: string;
    name: string;
    language: string;
    content: TemplateDraft;
};

/** Dados que a migração lê e grava. */
export interface TemplateLinkStore {
    localTemplates(): Promise<LocalTemplateRow[]>;
    updateLocalTemplate(id: string, content: TemplateDraft): Promise<void>;
    variables(companyId: string, templateId: string): Promise<TemplateVariable[]>;
    saveVariables(
        companyId: string,
        templateId: string,
        variables: TemplateVariable[],
    ): Promise<void>;
    buttonLinks(companyId: string, templateId: string): Promise<ButtonLink[]>;
    saveButtonLinks(companyId: string, templateId: string, links: ButtonLink[]): Promise<void>;
    /** Vínculos das conexões Evolution, cujos templates ficam no Kontal. */
    evolutionBindings(): Promise<
        { connectionId: string; companyId: string; purpose: TemplatePurpose; templateId: string }[]
    >;
    removeBinding(connectionId: string, purpose: TemplatePurpose): Promise<void>;
    pendingInvitationsWithoutToken(): Promise<{ id: string }[]>;
    setInvitationToken(id: string, hash: string, ciphertext: string): Promise<void>;
}

export interface MigrationResult {
    templates: number;
    removedButtons: number;
    unbound: number;
    invitations: number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Leva templates locais, vínculos e convites ao formato com link do Kontal. Idempotente.
 * Templates da Meta ficam de fora: o conteúdo deles está na Meta.
 */
export async function migrateTemplateLinks(deps: {
    store: TemplateLinkStore;
    cipher: ICredentialCipher;
    webUrl: string | undefined;
    log: (message: string) => void;
}): Promise<MigrationResult> {
    const { store, cipher, webUrl, log } = deps;
    const result: MigrationResult = { templates: 0, removedButtons: 0, unbound: 0, invitations: 0 };
    if (webUrl) {
        const defaults = new Map(defaultTemplates(webUrl).map(d => [d.draft.name, d.draft]));
        for (const row of await store.localTemplates()) {
            const draft = defaults.get(row.name);
            const buttons = row.content.buttons.flatMap((button, index) => {
                if (button.type !== 'URL') return [button];
                const link = button.link ?? draft?.buttons[index]?.link;
                if (!link) {
                    result.removedButtons++;
                    return [];
                }
                return [{ ...button, url: appLinkUrl(webUrl), link }];
            });
            // A posição do link é a do botão depois de remover os que ficaram sem link.
            const links: ButtonLink[] = buttons.flatMap((button, buttonIndex) =>
                button.type === 'URL' && button.link ? [{ buttonIndex, source: button.link }] : [],
            );
            const content = { ...row.content, buttons };
            const variables = await store.variables(row.companyId, row.id);
            const fixedVariables =
                draft?.variables &&
                draft.bodyText === row.content.bodyText &&
                (variables.length === 0 || variables.some(variable => variable.source === 'MANUAL'))
                    ? draft.variables
                    : null;
            const contentChanged = !same(content, row.content);
            const linksChanged = !same(links, await store.buttonLinks(row.companyId, row.id));
            if (contentChanged) await store.updateLocalTemplate(row.id, content);
            if (linksChanged) await store.saveButtonLinks(row.companyId, row.id, links);
            if (fixedVariables) await store.saveVariables(row.companyId, row.id, fixedVariables);
            if (draft && (contentChanged || linksChanged || fixedVariables)) result.templates++;
        }
        const templates = new Map((await store.localTemplates()).map(t => [t.id, t]));
        for (const binding of await store.evolutionBindings()) {
            const row = templates.get(binding.templateId);
            const links = row ? await store.buttonLinks(row.companyId, row.id) : [];
            const ready =
                row &&
                compatibleTemplate(
                    {
                        id: row.id,
                        name: row.name,
                        language: row.language,
                        category: row.content.category,
                        status: 'READY',
                        bodyText: row.content.bodyText,
                        headerFormat: row.content.header?.format ?? null,
                        headerText: row.content.header?.text ?? null,
                        footerText: row.content.footerText ?? null,
                        buttons: row.content.buttons.map((button, index) => ({
                            ...button,
                            link: links.find(l => l.buttonIndex === index)?.source,
                        })),
                        variables: await store.variables(row.companyId, row.id),
                    },
                    binding.purpose,
                    'EVOLUTION',
                );
            if (!ready) {
                await store.removeBinding(binding.connectionId, binding.purpose);
                result.unbound++;
            }
        }
    } else log('KONTAL_WEB_URL ausente: templates não migrados, só os tokens dos convites.');
    for (const { id } of await store.pendingInvitationsWithoutToken()) {
        const { token, hash } = newInvitationToken();
        await store.setInvitationToken(id, hash, cipher.encrypt(token, `invitation:${id}`));
        result.invitations++;
    }
    return result;
}

/** Store da migração sobre o Prisma. */
export function prismaTemplateLinkStore(db: PrismaService): TemplateLinkStore {
    return {
        localTemplates: async () =>
            (
                await db.whatsAppLocalTemplate.findMany({
                    select: {
                        id: true,
                        companyId: true,
                        name: true,
                        language: true,
                        content: true,
                    },
                })
            ).map(row => ({ ...row, content: row.content as unknown as TemplateDraft })),
        updateLocalTemplate: async (id, content) => {
            await db.whatsAppLocalTemplate.update({
                where: { id },
                data: { content: content as unknown as Prisma.InputJsonValue },
            });
        },
        variables: async (companyId, templateId) =>
            db.whatsAppTemplateVariable.findMany({
                where: { companyId, templateId },
                orderBy: { position: 'asc' },
                select: { source: true, value: true, fallback: true },
            }),
        saveVariables: async (companyId, templateId, variables) => {
            await db.$transaction([
                db.whatsAppTemplateVariable.deleteMany({ where: { companyId, templateId } }),
                db.whatsAppTemplateVariable.createMany({
                    data: variables.map((variable, index) => ({
                        companyId,
                        templateId,
                        position: index + 1,
                        source: variable.source,
                        value: variable.value ?? null,
                        fallback: variable.fallback ?? null,
                    })),
                }),
            ]);
        },
        buttonLinks: async (companyId, templateId) =>
            (
                await db.whatsAppTemplateButtonLink.findMany({
                    where: { companyId, templateId },
                    orderBy: { buttonIndex: 'asc' },
                    select: { buttonIndex: true, source: true },
                })
            ).map(link => ({ buttonIndex: link.buttonIndex, source: link.source as LinkField })),
        saveButtonLinks: async (companyId, templateId, links) => {
            await db.$transaction([
                db.whatsAppTemplateButtonLink.deleteMany({ where: { companyId, templateId } }),
                db.whatsAppTemplateButtonLink.createMany({
                    data: links.map(link => ({ companyId, templateId, ...link })),
                }),
            ]);
        },
        evolutionBindings: async () =>
            (
                await db.whatsAppTemplateBinding.findMany({
                    where: { connection: { provider: 'EVOLUTION' } },
                    select: {
                        connectionId: true,
                        purpose: true,
                        templateId: true,
                        connection: { select: { companyId: true } },
                    },
                })
            ).map(({ connection, ...binding }) => ({
                ...binding,
                companyId: connection.companyId,
            })),
        removeBinding: async (connectionId, purpose) => {
            await db.whatsAppTemplateBinding.delete({
                where: { connectionId_purpose: { connectionId, purpose } },
            });
        },
        pendingInvitationsWithoutToken: () =>
            db.companyInvitation.findMany({
                where: { status: 'PENDING', claimTokenHash: null },
                select: { id: true },
            }),
        setInvitationToken: async (id, hash, ciphertext) => {
            await db.companyInvitation.update({
                where: { id },
                data: { claimTokenHash: hash, claimTokenCiphertext: ciphertext },
            });
        },
    };
}

/** Roda a migração com o banco e a chave do ambiente, sem subir a aplicação. */
async function main(): Promise<void> {
    const config = {
        get: (key: string) => (key === 'PG_POOL_MAX' ? 2 : process.env[key]),
    } as unknown as ConfigService<Env, true>;
    const db = new PrismaService(config);
    try {
        const result = await migrateTemplateLinks({
            store: prismaTemplateLinkStore(db),
            cipher: new CredentialCipher(config),
            webUrl: process.env.KONTAL_WEB_URL || undefined,
            log: message => console.log(`[migrate-template-links] ${message}`),
        });
        console.log(`[migrate-template-links] ${JSON.stringify(result)}`);
    } finally {
        await db.$disconnect();
    }
}

if (process.argv[1]?.endsWith('migrate-template-links.js')) {
    main().catch((error: unknown) => {
        console.error('[migrate-template-links] falhou:', error);
        process.exitCode = 1;
    });
}
