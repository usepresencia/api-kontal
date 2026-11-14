import { createHmac } from 'node:crypto';
import { secureEqual } from './webhook-signature.js';

export interface UnsubscribeSubject {
    partyId: string;
    companyId: string;
}

const sign = (payload: string, secret: string) =>
    createHmac('sha256', secret).update(payload).digest('base64url');

/** Token do link de descadastro: identifica a contraparte e a empresa, assinado com HMAC. */
export function signUnsubscribeToken(subject: UnsubscribeSubject, secret: string): string {
    const payload = Buffer.from(
        JSON.stringify({ p: subject.partyId, c: subject.companyId }),
    ).toString('base64url');
    return `${payload}.${sign(payload, secret)}`;
}

/** Devolve o conteúdo do token ou `null` se ele estiver malformado ou adulterado. */
export function verifyUnsubscribeToken(token: string, secret: string): UnsubscribeSubject | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!payload || !signature || !secureEqual(signature, sign(payload, secret))) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
            p?: unknown;
            c?: unknown;
        };
        return typeof data.p === 'string' && typeof data.c === 'string'
            ? { partyId: data.p, companyId: data.c }
            : null;
    } catch {
        return null;
    }
}
