import type { Prisma } from '@prisma/client';
import type { MessageTemplate, TemplateDraft } from '@/domain/whatsapp/whatsapp-template.js';

/** Monta o template local a partir da linha salva, sem variáveis nem links de botão. */
export function localTemplateView(row: {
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
        ...(content.linkPreview === undefined ? {} : { linkPreview: content.linkPreview }),
        buttons: content.buttons,
    };
}
