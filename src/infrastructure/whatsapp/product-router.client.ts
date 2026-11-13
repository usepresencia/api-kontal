import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { IWhatsAppRouter } from '@/domain/whatsapp/whatsapp.ports.js';
import { routingSignature } from '@/utils/webhook-signature.js';
import { notConfigured } from '@/domain/whatsapp/whatsapp-errors.js';
import { providerJson } from './provider-http.js';

@Injectable()
export class ProductRouterClient implements IWhatsAppRouter {
    constructor(private readonly config: ConfigService<Env, true>) {}
    private async send(action: 'claim' | 'release', data: Record<string, string>): Promise<void> {
        const base = this.config.get('WHATSAPP_ROUTER_URL', { infer: true });
        const secret = this.config.get('WHATSAPP_ROUTING_SECRET', { infer: true });
        if (!base || !secret) throw notConfigured();
        const timestamp = String(Math.floor(Date.now() / 1000));
        const body = JSON.stringify({ ...data, product: 'KONTAL', action });
        await providerJson(`${base.replace(/\/$/, '')}/internal/whatsapp/products/${action}`, {
            method: 'POST',
            body,
            headers: {
                'Content-Type': 'application/json',
                'x-product-timestamp': timestamp,
                'x-product-signature': routingSignature(secret, timestamp, body),
            },
        });
    }
    claim(connectionId: string, companyId: string, phoneId: string, wabaId: string) {
        return this.send('claim', { connectionId, companyId, phoneId, wabaId });
    }
    release(connectionId: string, phoneId: string) {
        return this.send('release', { connectionId, phoneId });
    }
}
