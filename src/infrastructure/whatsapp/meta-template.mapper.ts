import { z } from 'zod';
import type {
    HeaderFormat,
    MessageTemplate,
    TemplateButton,
} from '@/domain/whatsapp/whatsapp-template.js';

/** Página de templates devolvida pela Graph API da Meta. */
export const metaTemplatePageSchema = z.object({
    data: z
        .array(
            z.object({
                id: z.string().regex(/^\d+$/),
                name: z.string().max(512),
                language: z.string().max(30),
                category: z.string().max(40),
                status: z.string().max(40),
                components: z
                    .array(
                        z.object({
                            type: z.string(),
                            format: z.string().optional(),
                            text: z.string().optional(),
                            buttons: z
                                .array(
                                    z.object({
                                        type: z.string(),
                                        text: z.string().optional(),
                                        url: z.string().optional(),
                                        phone_number: z.string().optional(),
                                    }),
                                )
                                .optional(),
                        }),
                    )
                    .max(20)
                    .optional(),
            }),
        )
        .max(100),
    paging: z
        .object({
            next: z.string().optional(),
            cursors: z.object({ after: z.string().max(4096).optional() }).optional(),
        })
        .optional(),
});

type MetaTemplate = z.infer<typeof metaTemplatePageSchema>['data'][number];

/** Converte um template da Meta no formato do Kontal, marcando os que exigem parâmetros não suportados. */
export function toMessageTemplate(item: MetaTemplate): MessageTemplate {
    const components = item.components ?? [];
    const header = components.find(c => c.type === 'HEADER');
    const buttons: TemplateButton[] = [];
    for (const b of components.find(c => c.type === 'BUTTONS')?.buttons ?? []) {
        if (['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type))
            buttons.push({
                type: b.type as TemplateButton['type'],
                text: b.text ?? '',
                ...(b.url ? { url: b.url } : {}),
                ...(b.phone_number ? { phoneNumber: b.phone_number } : {}),
            });
    }
    return {
        id: item.id,
        name: item.name,
        language: item.language,
        category: item.category,
        status: item.status,
        requiresExtraParameters:
            !!(header && header.format !== 'TEXT') ||
            components.some(c => !['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(c.type)) ||
            (components.find(c => c.type === 'BUTTONS')?.buttons ?? []).some(
                b => !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type),
            ),
        bodyText: components.find(c => c.type === 'BODY')?.text ?? '',
        headerFormat: ['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT'].includes(header?.format ?? '')
            ? (header!.format as HeaderFormat)
            : null,
        headerText: header?.text ?? null,
        footerText: components.find(c => c.type === 'FOOTER')?.text ?? null,
        buttons,
    };
}
