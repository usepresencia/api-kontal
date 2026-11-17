import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '@/config/env.schema.js';
import type { IEvolutionClient } from '@/domain/whatsapp/whatsapp.ports.js';
import type { EvolutionTemplateMessage } from '@/domain/whatsapp/whatsapp-template.js';
import {
    notConfigured,
    providerUnavailable,
    ProviderRequestError,
} from '@/domain/whatsapp/whatsapp-errors.js';
import { providerJson } from './provider-http.js';

const qrSchema = z.object({
    base64: z.string().optional(),
    qrcode: z.object({ base64: z.string().optional() }).optional(),
});
const EVOLUTION_EVENTS = ['CONNECTION_UPDATE', 'MESSAGES_UPSERT'];
@Injectable()
export class EvolutionClient implements IEvolutionClient {
    constructor(private readonly config: ConfigService<Env, true>) {}
    configured(): boolean {
        return [
            'EVOLUTION_API_URL',
            'EVOLUTION_API_KEY',
            'EVOLUTION_WEBHOOK_SECRET',
            'API_PUBLIC_URL',
        ].every(key => !!this.config.get(key as keyof Env));
    }
    private request(
        path: string,
        instance: string,
        method = 'GET',
        body?: unknown,
        allowMissing = false,
    ) {
        if (!this.configured()) throw notConfigured();
        if (!/^kontal-[a-f0-9-]{36}$/.test(instance)) throw providerUnavailable();
        const base = this.config.get('EVOLUTION_API_URL', { infer: true })!.replace(/\/$/, '');
        return providerJson(
            `${base}/${path}/${encodeURIComponent(instance)}`,
            {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    apikey: this.config.get('EVOLUTION_API_KEY', { infer: true })!,
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            },
            allowMissing,
        );
    }
    private qrValue(raw: unknown): string {
        const data = qrSchema.parse(raw);
        const qr = data.base64 ?? data.qrcode?.base64;
        if (!qr || qr.length > 500_000 || !/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(qr))
            throw providerUnavailable();
        return qr;
    }
    async create(instance: string, callbackUrl: string, callbackSecret: string): Promise<string> {
        if (!this.configured()) throw notConfigured();
        if (!/^kontal-[a-f0-9-]{36}$/.test(instance)) throw providerUnavailable();
        const base = this.config.get('EVOLUTION_API_URL', { infer: true })!.replace(/\/$/, '');
        let raw: unknown;
        try {
            raw = await providerJson(`${base}/instance/create`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: this.config.get('EVOLUTION_API_KEY', { infer: true })!,
                },
                body: JSON.stringify({
                    instanceName: instance,
                    qrcode: true,
                    integration: 'WHATSAPP-BAILEYS',
                    groupsIgnore: true,
                    syncFullHistory: false,
                    webhook: {
                        url: callbackUrl,
                        enabled:
                            this.config.get('EVOLUTION_WEBHOOK_ENABLED', { infer: true }) !== false,
                        byEvents: false,
                        headers: { 'x-kontal-webhook-secret': callbackSecret },
                        events: EVOLUTION_EVENTS,
                    },
                }),
            });
        } catch (error) {
            if (!(error instanceof ProviderRequestError) || error.httpStatus !== 409) throw error;
        }
        await this.setWebhook(instance, callbackUrl, callbackSecret);
        try {
            return this.qrValue(raw);
        } catch {
            return this.qr(instance);
        }
    }
    async setWebhook(instance: string, callbackUrl: string, callbackSecret: string): Promise<void> {
        await this.request('webhook/set', instance, 'POST', {
            webhook: {
                url: callbackUrl,
                enabled: this.config.get('EVOLUTION_WEBHOOK_ENABLED', { infer: true }) !== false,
                byEvents: false,
                headers: { 'x-kontal-webhook-secret': callbackSecret },
                events: EVOLUTION_EVENTS,
            },
        });
    }
    async qr(instance: string): Promise<string> {
        for (let attempt = 0; attempt < 4; attempt++) {
            const raw = await this.request('instance/connect', instance);
            try {
                return this.qrValue(raw);
            } catch (error) {
                if (error instanceof ProviderRequestError || attempt === 3) throw error;
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        }
        throw providerUnavailable();
    }
    async state(instance: string) {
        const raw = z
            .object({
                instance: z.object({ instanceName: z.string().optional(), state: z.string() }),
            })
            .parse(await this.request('instance/connectionState', instance));
        if (raw.instance.instanceName && raw.instance.instanceName !== instance)
            throw providerUnavailable();
        if (raw.instance.state !== 'open') return { connected: false, phone: null, name: null };
        const base = this.config.get('EVOLUTION_API_URL', { infer: true })!.replace(/\/$/, '');
        const rows = z
            .array(
                z.object({
                    name: z.string().optional(),
                    instanceName: z.string().optional(),
                    ownerJid: z.string().nullish(),
                    number: z.string().nullish(),
                    profileName: z.string().nullish(),
                    instance: z
                        .object({ instanceName: z.string(), owner: z.string().nullish() })
                        .optional(),
                }),
            )
            .parse(
                await providerJson(
                    `${base}/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`,
                    { headers: { apikey: this.config.get('EVOLUTION_API_KEY', { infer: true })! } },
                ),
            );
        const row = rows.find(
            r => (r.name ?? r.instanceName ?? r.instance?.instanceName) === instance,
        );
        if (!row) throw providerUnavailable();
        return {
            connected: true,
            phone: (row?.ownerJid ?? row?.number ?? row?.instance?.owner)?.split('@')[0] ?? null,
            name: row?.profileName ?? null,
        };
    }
    async disconnect(instance: string): Promise<void> {
        try {
            await this.request('instance/logout', instance, 'DELETE', undefined, true);
        } catch {
            // Segue para a exclusão mesmo se o logout for recusado.
        }
        await this.request('instance/delete', instance, 'DELETE', undefined, true);
    }
    async send(instance: string, phone: string, text: string): Promise<void> {
        const result = z
            .object({ key: z.object({ id: z.string().min(1) }) })
            .safeParse(
                await this.request('message/sendText', instance, 'POST', { number: phone, text }),
            );
        if (!result.success) throw providerUnavailable();
    }
    async sendButtons(
        instance: string,
        phone: string,
        text: string,
        button: { id: string; title: string },
    ): Promise<void> {
        const raw = await this.request('message/sendButtons', instance, 'POST', {
            number: phone,
            title: text,
            buttons: [{ type: 'reply', displayText: button.title, id: button.id }],
        });
        if (!z.object({ key: z.object({ id: z.string().min(1) }) }).safeParse(raw).success)
            throw providerUnavailable();
    }
    async sendTemplate(
        instance: string,
        phone: string,
        message: EvolutionTemplateMessage,
    ): Promise<void> {
        if (message.buttons.length) {
            const raw = await this.request('message/sendButtons', instance, 'POST', {
                number: phone,
                title: message.header || message.body,
                ...(message.header ? { description: message.body } : {}),
                ...(message.footer ? { footer: message.footer } : {}),
                ...(message.media || message.previewImageUrl
                    ? { thumbnailUrl: message.media?.base64 ?? message.previewImageUrl }
                    : {}),
                buttons: message.buttons.map((button, index) => ({
                    type:
                        button.type === 'QUICK_REPLY'
                            ? 'reply'
                            : button.type === 'URL'
                              ? 'url'
                              : 'call',
                    displayText: button.text,
                    ...(button.type === 'QUICK_REPLY'
                        ? {
                              id:
                                  message.buttonIds?.[index] ??
                                  `kontal:${message.templateId}:${index}`,
                          }
                        : {}),
                    ...(button.type === 'URL' ? { url: button.url } : {}),
                    ...(button.type === 'PHONE_NUMBER' ? { phoneNumber: button.phoneNumber } : {}),
                })),
            });
            if (!z.object({ key: z.object({ id: z.string().min(1) }) }).safeParse(raw).success)
                throw providerUnavailable();
            return;
        }
        const text = [message.header, message.body, message.footer].filter(Boolean).join('\n\n');
        if (!message.media) return this.send(instance, phone, text);
        const raw = await this.request('message/sendMedia', instance, 'POST', {
            number: phone,
            mediatype:
                message.media.format === 'IMAGE'
                    ? 'image'
                    : message.media.format === 'VIDEO'
                      ? 'video'
                      : 'document',
            mimetype: message.media.mimetype,
            media: message.media.base64,
            caption: text,
            fileName:
                message.media.format === 'DOCUMENT'
                    ? 'documento.pdf'
                    : message.media.format === 'VIDEO'
                      ? 'video.mp4'
                      : 'imagem',
        });
        if (!z.object({ key: z.object({ id: z.string().min(1) }) }).safeParse(raw).success)
            throw providerUnavailable();
    }
}
