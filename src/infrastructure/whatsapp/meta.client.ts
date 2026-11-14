import type { MessageTemplate } from '@/domain/whatsapp/whatsapp-template.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { Env } from '@/config/env.schema.js';
import type { IMetaClient, MetaIdentity, MetaHealth } from '@/domain/whatsapp/whatsapp.ports.js';
import {
    notConfigured,
    providerUnavailable,
    ProviderRequestError,
} from '@/domain/whatsapp/whatsapp-errors.js';
import { metaTemplatePageSchema, toMessageTemplate } from './meta-template.mapper.js';
import { providerJson } from './provider-http.js';

const phoneSchema = z.object({
    id: z.string(),
    display_phone_number: z.string(),
    verified_name: z.string().optional(),
});
const healthSchema = z.object({
    quality_rating: z.string().optional(),
    health_status: z.object({
        can_send_message: z.enum(['AVAILABLE', 'LIMITED', 'BLOCKED']),
        entities: z
            .array(
                z.object({
                    errors: z
                        .array(
                            z.object({
                                error_code: z.number(),
                                error_description: z.string().optional(),
                            }),
                        )
                        .optional(),
                }),
            )
            .optional(),
    }),
});
@Injectable()
export class MetaClient implements IMetaClient {
    constructor(private readonly config: ConfigService<Env, true>) {}
    configured(): boolean {
        return [
            'META_APP_ID',
            'META_APP_SECRET',
            'META_CONFIG_ID',
            'WHATSAPP_ROUTER_URL',
            'WHATSAPP_ROUTING_SECRET',
        ].every(k => !!this.config.get(k as keyof Env));
    }
    private base(): string {
        if (!this.configured()) throw notConfigured();
        return `https://graph.facebook.com/${this.config.get('META_GRAPH_VERSION', { infer: true })}`;
    }
    private request(path: string, token: string, method = 'GET', data?: Record<string, unknown>) {
        const proof = createHmac('sha256', this.config.get('META_APP_SECRET', { infer: true })!)
            .update(token)
            .digest('hex');
        const separator = path.includes('?') ? '&' : '?';
        return providerJson(`${this.base()}/${path}${separator}appsecret_proof=${proof}`, {
            method,
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            ...(data ? { body: JSON.stringify(data) } : {}),
        });
    }
    async identify(code: string, phoneId: string, wabaId: string): Promise<MetaIdentity> {
        const appId = this.config.get('META_APP_ID', { infer: true })!;
        const appSecret = this.config.get('META_APP_SECRET', { infer: true })!;
        const params = new URLSearchParams({ client_id: appId, client_secret: appSecret, code });
        const redirect = this.config.get('META_REDIRECT_URI', { infer: true });
        if (redirect) params.set('redirect_uri', redirect);
        const { access_token: token } = z
            .object({ access_token: z.string().min(1) })
            .parse(await providerJson(`${this.base()}/oauth/access_token?${params}`));
        const debugParams = new URLSearchParams({ input_token: token });
        const debug = z
            .object({
                data: z.object({
                    is_valid: z.boolean(),
                    app_id: z.string(),
                    scopes: z.array(z.string()),
                }),
            })
            .parse(
                await providerJson(`${this.base()}/debug_token?${debugParams}`, {
                    headers: { Authorization: `Bearer ${appId}|${appSecret}` },
                }),
            );
        if (
            !debug.data.is_valid ||
            debug.data.app_id !== appId ||
            !['whatsapp_business_management', 'whatsapp_business_messaging'].every(scope =>
                debug.data.scopes.includes(scope),
            )
        )
            throw providerUnavailable();
        const phones = z
            .object({ data: z.array(phoneSchema) })
            .parse(
                await this.request(
                    `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100`,
                    token,
                ),
            );
        const phone = phones.data.find(p => p.id === phoneId);
        if (!phone) throw providerUnavailable();
        return {
            token,
            phoneId,
            wabaId,
            phone: phone.display_phone_number,
            name: phone.verified_name ?? null,
        };
    }
    private async snapshot(
        phoneId: string,
        token: string,
    ): Promise<{ health: MetaHealth; needsRegister: boolean }> {
        const raw = healthSchema.parse(
            await this.request(`${phoneId}?fields=health_status,quality_rating`, token),
        );
        const errors = raw.health_status.entities?.flatMap(e => e.errors ?? []) ?? [];
        const needsRegister = errors.some(e => e.error_code === 141000);
        return {
            needsRegister,
            health: {
                connected: !needsRegister,
                canSend:
                    !needsRegister &&
                    ['AVAILABLE', 'LIMITED'].includes(raw.health_status.can_send_message),
                qualityRating: raw.quality_rating ?? null,
                blockers: errors.map(e => e.error_description ?? `Pendência Meta ${e.error_code}`),
            },
        };
    }
    async activate(identity: MetaIdentity, pin: string): Promise<MetaHealth> {
        const subscribed = z
            .object({ success: z.literal(true) })
            .safeParse(
                await this.request(
                    `${identity.wabaId}/subscribed_apps`,
                    identity.token,
                    'POST',
                    {},
                ),
            );
        if (!subscribed.success) throw providerUnavailable();
        let result = await this.snapshot(identity.phoneId, identity.token);
        if (result.needsRegister) {
            const registered = z.object({ success: z.literal(true) }).safeParse(
                await this.request(`${identity.phoneId}/register`, identity.token, 'POST', {
                    messaging_product: 'whatsapp',
                    pin,
                }),
            );
            if (!registered.success) throw providerUnavailable();
            result = await this.snapshot(identity.phoneId, identity.token);
        }
        return result.health;
    }
    async health(phoneId: string, token: string): Promise<MetaHealth> {
        return (await this.snapshot(phoneId, token)).health;
    }
    async templates(wabaId: string, token: string): Promise<MessageTemplate[]> {
        const rows: MessageTemplate[] = [];
        let after: string | undefined;
        for (let page = 0; page < 20; page++) {
            const query = new URLSearchParams({
                fields: 'id,name,status,category,language,components',
                limit: '100',
            });
            if (after) query.set('after', after);
            const result = metaTemplatePageSchema.parse(
                await this.request(`${wabaId}/message_templates?${query}`, token),
            );
            rows.push(...result.data.map(toMessageTemplate));
            if (!result.paging?.next) return rows;
            const cursor = result.paging.cursors?.after;
            if (!cursor || cursor === after) throw providerUnavailable();
            after = cursor;
        }
        throw providerUnavailable();
    }
    async createTemplate(
        wabaId: string,
        token: string,
        name: string,
        language: string,
        category: string,
        components: Record<string, unknown>[],
    ) {
        return z
            .object({ id: z.string().regex(/^\d+$/), status: z.string().default('PENDING') })
            .parse(
                await this.request(`${wabaId}/message_templates`, token, 'POST', {
                    name,
                    language,
                    category,
                    components,
                }),
            );
    }
    async updateTemplate(
        id: string,
        token: string,
        category: string,
        components: Record<string, unknown>[],
    ): Promise<void> {
        z.object({ success: z.literal(true) }).parse(
            await this.request(id, token, 'POST', { category, components }),
        );
    }
    async deleteTemplate(wabaId: string, token: string, id: string, name: string): Promise<void> {
        const query = new URLSearchParams({ name, hsm_id: id });
        z.object({ success: z.literal(true) }).parse(
            await this.request(`${wabaId}/message_templates?${query}`, token, 'DELETE'),
        );
    }
    async uploadTemplateMedia(token: string, bytes: Uint8Array, mime: string): Promise<string> {
        const appId = this.config.get('META_APP_ID', { infer: true })!;
        const query = new URLSearchParams({
            file_length: String(bytes.byteLength),
            file_type: mime,
            file_name: `template.${mime === 'application/pdf' ? 'pdf' : mime.split('/')[1]}`,
        });
        const session = z
            .object({
                id: z
                    .string()
                    .max(4096)
                    .regex(/^upload:[a-zA-Z0-9_?=&%+.~-]+$/),
            })
            .parse(await this.request(`${appId}/uploads?${query}`, token, 'POST'));
        const result = await providerJson(`${this.base()}/${session.id}`, {
            method: 'POST',
            headers: { Authorization: `OAuth ${token}`, file_offset: '0', 'Content-Type': mime },
            body: new Uint8Array(bytes),
        });
        return z.object({ h: z.string().min(1).max(8192) }).parse(result).h;
    }
    private assertSent(raw: unknown): void {
        if (
            !z
                .object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) })
                .safeParse(raw).success
        )
            throw providerUnavailable();
    }
    async sendText(phoneId: string, token: string, phone: string, text: string): Promise<boolean> {
        try {
            this.assertSent(
                await this.request(`${phoneId}/messages`, token, 'POST', {
                    messaging_product: 'whatsapp',
                    to: phone,
                    type: 'text',
                    text: { body: text, preview_url: false },
                }),
            );
            return true;
        } catch (error) {
            if (error instanceof ProviderRequestError && error.providerCode === 131047)
                return false;
            throw error;
        }
    }
    async sendInteractiveButtons(
        phoneId: string,
        token: string,
        phone: string,
        text: string,
        button: { id: string; title: string },
    ): Promise<boolean> {
        try {
            this.assertSent(
                await this.request(`${phoneId}/messages`, token, 'POST', {
                    messaging_product: 'whatsapp',
                    to: phone,
                    type: 'interactive',
                    interactive: {
                        type: 'button',
                        body: { text },
                        action: {
                            buttons: [
                                { type: 'reply', reply: { id: button.id, title: button.title } },
                            ],
                        },
                    },
                }),
            );
            return true;
        } catch (error) {
            if (error instanceof ProviderRequestError && error.providerCode === 131047)
                return false;
            throw error;
        }
    }
    async send(
        phoneId: string,
        token: string,
        phone: string,
        template: string,
        language: string,
        parameters: string[],
        buttonPayloads: string[] = [],
        buttonUrlSuffixes: string[] = [],
    ): Promise<void> {
        const raw = await this.request(`${phoneId}/messages`, token, 'POST', {
            messaging_product: 'whatsapp',
            to: phone,
            type: 'template',
            template: {
                name: template,
                language: { code: language },
                components: [
                    { type: 'body', parameters: parameters.map(text => ({ type: 'text', text })) },
                    ...buttonPayloads.map((payload, index) => ({
                        type: 'button',
                        sub_type: 'quick_reply',
                        index: String(index),
                        parameters: [{ type: 'payload', payload }],
                    })),
                    ...buttonUrlSuffixes.map((text, index) => ({
                        type: 'button',
                        sub_type: 'url',
                        index: String(buttonPayloads.length + index),
                        parameters: [{ type: 'text', text }],
                    })),
                ],
            },
        });
        this.assertSent(raw);
    }
}
