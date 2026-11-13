import { z } from 'zod';
import { VARIABLE_SOURCES, templateVariables } from '@/domain/whatsapp/whatsapp-template.js';
export const templateDraftSchema = z
    .strictObject({
        name: z
            .string()
            .trim()
            .regex(/^[a-z][a-z0-9_]{0,99}$/, 'Use letras minúsculas, números e sublinhado.'),
        language: z
            .string()
            .regex(/^[a-z]{2,3}(?:_[A-Z]{2,3})?$/)
            .default('pt_BR'),
        category: z.enum(['UTILITY', 'MARKETING', 'AUTHENTICATION']),
        bodyText: z.string().trim().max(1024).default(''),
        bodyExamples: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
        header: z
            .strictObject({
                format: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT']),
                text: z.string().trim().max(60).optional(),
                mediaId: z.uuid().optional(),
            })
            .optional(),
        footerText: z.string().trim().max(60).optional(),
        buttons: z
            .array(
                z.discriminatedUnion('type', [
                    z.strictObject({
                        type: z.literal('QUICK_REPLY'),
                        text: z.string().trim().min(1).max(25),
                    }),
                    z.strictObject({
                        type: z.literal('URL'),
                        text: z.string().trim().min(1).max(25),
                        url: z
                            .url()
                            .max(2000)
                            .refine(
                                url =>
                                    ['https:', 'http:'].includes(new URL(url).protocol) &&
                                    !url.includes('{{'),
                                'Use uma URL estática HTTP ou HTTPS.',
                            ),
                    }),
                    z.strictObject({
                        type: z.literal('PHONE_NUMBER'),
                        text: z.string().trim().min(1).max(25),
                        phoneNumber: z.string().regex(/^\+?[1-9]\d{7,14}$/),
                    }),
                ]),
            )
            .max(10)
            .default([]),
        securityRecommendation: z.boolean().optional(),
        codeExpirationMinutes: z.number().int().min(1).max(90).optional(),
        variables: z
            .array(
                z.strictObject({
                    source: z.enum(VARIABLE_SOURCES),
                    value: z.string().trim().max(1024).nullish(),
                    fallback: z.string().trim().max(1024).nullish(),
                }),
            )
            .max(20)
            .default([]),
    })
    .superRefine((draft, ctx) => {
        const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
        if (draft.category === 'AUTHENTICATION') {
            if (draft.header || draft.footerText || draft.buttons.length)
                issue('Templates de autenticação usam o formato OTP da Meta.');
            return;
        }
        if (!draft.bodyText) issue('Informe o corpo da mensagem.');
        const vars = templateVariables(draft.bodyText);
        if (
            vars.length > 20 ||
            vars.some((n, i) => n !== i + 1) ||
            (draft.bodyExamples.length > 0 && vars.length !== draft.bodyExamples.length)
        )
            issue('Informe um exemplo para cada variável sequencial, começando em {{1}}.');
        if (/\{\{|\}\}/.test(draft.bodyText.replace(/\{\{\d+\}\}/g, '')))
            issue('Variável inválida. Use {{1}}, {{2}} e assim por diante.');
        if (
            draft.header?.format === 'TEXT' &&
            (!draft.header.text || /\{\{|\}\}/.test(draft.header.text))
        )
            issue('Informe um cabeçalho de texto sem variáveis.');
        if (draft.variables.some(v => v.source === 'FIXED' && !v.value))
            issue('Informe o valor fixo de cada variável marcada como valor escrito.');
        if (draft.header && draft.header.format !== 'TEXT' && !draft.header.mediaId)
            issue('Envie a mídia do cabeçalho.');
        if (
            draft.buttons.filter(b => b.type === 'URL').length > 2 ||
            draft.buttons.filter(b => b.type === 'PHONE_NUMBER').length > 1
        )
            issue('Use até dois botões de URL e um de telefone.');
    });
