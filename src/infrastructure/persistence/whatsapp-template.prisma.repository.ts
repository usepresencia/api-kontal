import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    HeaderFormat,
    IWhatsAppTemplateRepository,
    TemplateBinding,
    TemplatePurpose,
    TemplateDraft,
    MessageTemplate,
    TemplateVariable,
    LinkField,
} from '@/domain/whatsapp/whatsapp-template.js';
import { PrismaService } from './prisma.service.js';
@Injectable()
export class WhatsAppTemplatePrismaRepository implements IWhatsAppTemplateRepository {
    constructor(private readonly db: PrismaService) {}
    private localView(row: {
        id: string;
        name: string;
        language: string;
        content: Prisma.JsonValue;
    }): MessageTemplate {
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
            buttons: content.buttons,
        };
    }
    async variables(companyId: string) {
        const rows = await this.db.whatsAppTemplateVariable.findMany({
            where: { companyId },
            orderBy: { position: 'asc' },
            select: { templateId: true, source: true, value: true, fallback: true },
        });
        const result: Record<string, TemplateVariable[]> = {};
        for (const { templateId, ...variable } of rows) (result[templateId] ??= []).push(variable);
        return result;
    }
    async saveVariables(companyId: string, templateId: string, variables: TemplateVariable[]) {
        await this.db.$transaction([
            this.db.whatsAppTemplateVariable.deleteMany({ where: { companyId, templateId } }),
            this.db.whatsAppTemplateVariable.createMany({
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
    }
    async removeVariables(companyId: string, templateId: string) {
        await this.db.$transaction([
            this.db.whatsAppTemplateVariable.deleteMany({ where: { companyId, templateId } }),
            this.db.whatsAppTemplateButtonLink.deleteMany({ where: { companyId, templateId } }),
        ]);
    }
    async buttonLinks(companyId: string) {
        const rows = await this.db.whatsAppTemplateButtonLink.findMany({
            where: { companyId },
            orderBy: { buttonIndex: 'asc' },
            select: { templateId: true, buttonIndex: true, source: true },
        });
        const result: Record<string, { buttonIndex: number; source: LinkField }[]> = {};
        for (const { templateId, buttonIndex, source } of rows)
            (result[templateId] ??= []).push({ buttonIndex, source: source as LinkField });
        return result;
    }
    async saveButtonLinks(
        companyId: string,
        templateId: string,
        links: { buttonIndex: number; source: LinkField }[],
    ) {
        await this.db.$transaction([
            this.db.whatsAppTemplateButtonLink.deleteMany({ where: { companyId, templateId } }),
            this.db.whatsAppTemplateButtonLink.createMany({
                data: links.map(link => ({ companyId, templateId, ...link })),
            }),
        ]);
    }
    async localTemplates(companyId: string) {
        const rows = await this.db.whatsAppLocalTemplate.findMany({
            where: { companyId, company: { isActive: true } },
            select: { id: true, name: true, language: true, content: true },
            orderBy: { name: 'asc' },
        });
        return rows.map(row => this.localView(row));
    }
    async localTemplate(companyId: string, id: string) {
        const row = await this.db.whatsAppLocalTemplate.findFirst({
            where: { companyId, id, company: { isActive: true } },
        });
        return row ? { ...this.localView(row), headerMedia: row.headerMedia } : null;
    }
    async saveLocal(companyId: string, draft: TemplateDraft, id?: string, media?: string | null) {
        try {
            return await this.db.$transaction(async tx => {
                const data = {
                    name: draft.name,
                    language: draft.language,
                    content: draft as unknown as Prisma.InputJsonValue,
                    headerMedia: media ?? null,
                };
                if (id) {
                    const updated = await tx.whatsAppLocalTemplate.updateMany({
                        where: { companyId, id },
                        data,
                    });
                    if (!updated.count)
                        throw new DomainError(ErrorCode.NOT_FOUND, 'Template não encontrado.');
                    await tx.whatsAppTemplateBinding.deleteMany({
                        where: { templateId: id, connection: { companyId } },
                    });
                    const row = await tx.whatsAppLocalTemplate.findFirstOrThrow({
                        where: { companyId, id },
                    });
                    return this.localView(row);
                }
                return this.localView(
                    await tx.whatsAppLocalTemplate.create({ data: { companyId, ...data } }),
                );
            });
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
                throw new DomainError(
                    ErrorCode.VALIDATION_ERROR,
                    'Já existe um template com esse nome e idioma.',
                );
            throw error;
        }
    }
    async removeLocal(companyId: string, id: string) {
        return this.db.$transaction(async tx => {
            const removed = await tx.whatsAppLocalTemplate.deleteMany({ where: { companyId, id } });
            if (removed.count)
                await tx.whatsAppTemplateBinding.deleteMany({
                    where: { templateId: id, connection: { companyId } },
                });
            return removed.count > 0;
        });
    }
    bindings(connectionId: string) {
        return this.db.whatsAppTemplateBinding.findMany({
            where: { connectionId },
            select: { purpose: true, templateId: true, name: true, language: true },
        });
    }
    async bind(connectionId: string, input: TemplateBinding) {
        await this.db.whatsAppTemplateBinding.upsert({
            where: { connectionId_purpose: { connectionId, purpose: input.purpose } },
            create: { connectionId, ...input },
            update: input,
        });
    }
    async unbind(connectionId: string, purpose: TemplatePurpose) {
        await this.db.whatsAppTemplateBinding.deleteMany({ where: { connectionId, purpose } });
    }
    async removeBindings(connectionId: string, templateId: string) {
        await this.db.whatsAppTemplateBinding.deleteMany({ where: { connectionId, templateId } });
    }
    async saveMedia(connectionId: string, handle: string, format: Exclude<HeaderFormat, 'TEXT'>) {
        await this.db.whatsAppTemplateMedia.deleteMany({
            where: { connectionId, createdAt: { lt: new Date(Date.now() - 7 * 86400000) } },
        });
        return (
            await this.db.whatsAppTemplateMedia.create({
                data: { connectionId, handle, format },
                select: { id: true },
            })
        ).id;
    }
    async media(connectionId: string, id: string, format: HeaderFormat) {
        return (
            (
                await this.db.whatsAppTemplateMedia.findFirst({
                    where: {
                        connectionId,
                        id,
                        format,
                        createdAt: { gt: new Date(Date.now() - 86400000) },
                    },
                    select: { handle: true },
                })
            )?.handle ?? null
        );
    }
}
