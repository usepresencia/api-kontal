import { ConsentReplyService } from '@/application/consent/consent-reply.service.js';
import {
    Body,
    Controller,
    Headers,
    HttpCode,
    Inject,
    Param,
    ParseUUIDPipe,
    Post,
    Req,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { z } from 'zod';
import type { Env } from '@/config/env.schema.js';
import { WhatsAppEvolutionService } from '@/application/whatsapp/whatsapp-evolution.service.js';
import { WhatsAppService } from '@/application/whatsapp/whatsapp.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';
import {
    WHATSAPP_MESSAGE_REPOSITORY,
    type IWhatsAppMessageRepository,
} from '@/domain/whatsapp/whatsapp-message.js';
import {
    WHATSAPP_REPOSITORY,
    type IWhatsAppRepository,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { routingSignature, secureEqual } from '@/utils/webhook-signature.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const evolutionSchema = z.object({
    event: z.string().max(100),
    instance: z.string().max(100),
    data: z.unknown(),
});
const evolutionMessageSchema = z.object({
    key: z.object({
        id: z.string().min(1).max(250),
        remoteJid: z.string().max(100),
        fromMe: z.boolean().optional(),
    }),
    message: z
        .object({
            conversation: z.string().max(4096).optional(),
            extendedTextMessage: z.object({ text: z.string().max(4096) }).optional(),
            buttonsResponseMessage: z
                .object({ selectedButtonId: z.string().max(250) })
                .passthrough()
                .optional(),
            templateButtonReplyMessage: z
                .object({ selectedId: z.string().max(250) })
                .passthrough()
                .optional(),
        })
        .passthrough()
        .optional(),
    messageTimestamp: z.coerce.number().int().positive(),
});
const metaSchema = z.object({
    product: z.literal('KONTAL'),
    purpose: z.literal('META_WEBHOOK'),
    connectionId: z.uuid(),
    entry: z
        .array(
            z.object({
                id: z.string(),
                changes: z
                    .array(
                        z
                            .object({
                                field: z.string().max(100).optional(),
                                value: z
                                    .object({
                                        messages: z
                                            .array(
                                                z.object({
                                                    id: z.string().min(1).max(250),
                                                    from: z.string().regex(/^[1-9]\d{7,14}$/),
                                                    timestamp: z.string().regex(/^\d{10}$/),
                                                    type: z.string().max(40).optional(),
                                                    text: z
                                                        .object({ body: z.string().max(4096) })
                                                        .optional(),
                                                    button: z
                                                        .object({
                                                            payload: z.string().max(250).optional(),
                                                        })
                                                        .passthrough()
                                                        .optional(),
                                                    interactive: z
                                                        .object({
                                                            button_reply: z
                                                                .object({ id: z.string().max(250) })
                                                                .passthrough()
                                                                .optional(),
                                                        })
                                                        .passthrough()
                                                        .optional(),
                                                }),
                                            )
                                            .max(100)
                                            .optional(),
                                        metadata: z
                                            .object({ phone_number_id: z.string() })
                                            .optional(),
                                    })
                                    .passthrough(),
                            })
                            .passthrough(),
                    )
                    .max(100),
            }),
        )
        .max(100),
});
@Public()
@Controller('webhooks/whatsapp')
export class WhatsAppWebhooksController {
    constructor(
        private readonly whatsapp: WhatsAppService,
        private readonly evolutionConnection: WhatsAppEvolutionService,
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(WHATSAPP_MESSAGE_REPOSITORY) private readonly messages: IWhatsAppMessageRepository,
        private readonly config: ConfigService<Env, true>,
        private readonly consentReplies: ConsentReplyService,
    ) {}
    @Post('evolution/:id')
    @HttpCode(200)
    async evolution(
        @Param('id', ParseUUIDPipe) id: string,
        @Headers('x-kontal-webhook-secret') signature: string | undefined,
        @Body(new ZodValidationPipe(evolutionSchema)) body: z.infer<typeof evolutionSchema>,
    ) {
        const row = await this.repo.findById(id);
        if (
            !row ||
            row.provider !== 'EVOLUTION' ||
            !signature ||
            !secureEqual(signature, this.evolutionConnection.evolutionSecret(row)) ||
            body.instance !== row.instanceName
        )
            throw new UnauthorizedException();
        if (['connection.update', 'CONNECTION_UPDATE'].includes(body.event))
            await this.whatsapp.refresh(row.companyId, row.id);
        if (['messages.upsert', 'MESSAGES_UPSERT'].includes(body.event))
            await this.recordEvolutionMessages(row, body.data);
        return { received: true };
    }
    @Post('meta')
    @HttpCode(200)
    async meta(
        @Req() req: Request & { rawBody?: Buffer },
        @Headers('x-product-timestamp') timestamp: string | undefined,
        @Headers('x-product-signature') signature: string | undefined,
        @Body(new ZodValidationPipe(metaSchema)) body: z.infer<typeof metaSchema>,
    ) {
        const secret = this.config.get('WHATSAPP_ROUTING_SECRET', { infer: true });
        if (
            !secret ||
            !req.rawBody ||
            !timestamp ||
            !/^\d{10}$/.test(timestamp) ||
            Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
            !signature ||
            !secureEqual(signature, routingSignature(secret, timestamp, req.rawBody))
        )
            throw new UnauthorizedException();
        const seen = new Set<string>();
        for (const entry of body.entry)
            for (const change of entry.changes) {
                const phoneId = change.value.metadata?.phone_number_id;
                if (!phoneId) continue;
                const row = await this.repo.findMeta(phoneId, entry.id);
                if (!row || row.id !== body.connectionId) continue;
                if (change.field === 'messages')
                    for (const message of change.value.messages ?? []) {
                        const at = new Date(Number(message.timestamp) * 1000);
                        if (message.type !== 'system' && at.getTime() <= Date.now()) {
                            await this.repo.recordInbound(row.companyId, row.id, message.from, at);
                            await this.messages.record({
                                companyId: row.companyId,
                                connectionId: row.id,
                                contactPhone: message.from,
                                direction: 'INBOUND',
                                kind: message.text ? 'TEXT' : 'OTHER',
                                body: message.text?.body ?? `[${message.type ?? 'mensagem'}]`,
                                providerMessageId: message.id,
                                sentAt: at,
                            });
                            await this.applyConsentReply(
                                row,
                                message.from,
                                message.button?.payload ?? message.interactive?.button_reply?.id,
                            );
                        }
                    }
                if (!seen.has(row.id)) {
                    seen.add(row.id);
                    await this.whatsapp.refresh(row.companyId, row.id);
                }
            }
        return { received: true };
    }
    private async recordEvolutionMessages(row: WhatsAppConnection, data: unknown) {
        for (const item of Array.isArray(data) ? data : [data]) {
            const parsed = evolutionMessageSchema.safeParse(item);
            if (!parsed.success || parsed.data.key.fromMe) continue;
            const { key, message, messageTimestamp } = parsed.data;
            const jid = /^(\d{8,15})@s\.whatsapp\.net$/.exec(key.remoteJid);
            if (!jid) continue;
            const text = message?.conversation ?? message?.extendedTextMessage?.text;
            await this.messages.record({
                companyId: row.companyId,
                connectionId: row.id,
                contactPhone: jid[1],
                direction: 'INBOUND',
                kind: text ? 'TEXT' : 'OTHER',
                body: text ?? '[mensagem]',
                providerMessageId: key.id,
                sentAt: new Date(messageTimestamp * 1000),
            });
            await this.applyConsentReply(
                row,
                jid[1],
                message?.buttonsResponseMessage?.selectedButtonId ??
                    message?.templateButtonReplyMessage?.selectedId,
            );
        }
    }

    /** Só o clique em um botão altera o consentimento; falhas aqui não afetam o registro da mensagem. */
    private async applyConsentReply(
        row: WhatsAppConnection,
        from: string,
        buttonId: string | undefined,
    ) {
        if (!buttonId) return;
        try {
            await this.consentReplies.handle(row, from, buttonId);
        } catch {
            return;
        }
    }
}
