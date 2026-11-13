import { createHmac, timingSafeEqual } from 'node:crypto';

/** Compara dois textos em tempo constante. */
export function secureEqual(actual: string, expected: string): boolean {
    const a = Buffer.from(actual);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}
/** Assinatura HMAC-SHA256 de `timestamp.corpo` usada nos webhooks entre produtos. */
export function routingSignature(secret: string, timestamp: string, body: Buffer | string): string {
    return createHmac('sha256', secret).update(timestamp).update('.').update(body).digest('hex');
}
