import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import { notConfigured } from '@/domain/whatsapp/whatsapp-errors.js';

@Injectable()
export class CredentialCipher implements ICredentialCipher {
    constructor(private readonly config: ConfigService<Env, true>) {}
    configured(): boolean {
        return !!this.config.get('ENCRYPTION_KEY', { infer: true });
    }
    private key(): Buffer {
        const key = this.config.get('ENCRYPTION_KEY', { infer: true });
        if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw notConfigured();
        return Buffer.from(key, 'hex');
    }
    encrypt(value: string, context: string): string {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
        cipher.setAAD(Buffer.from(context));
        const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
        return [iv, cipher.getAuthTag(), data].map(v => v.toString('base64')).join(':');
    }
    decrypt(value: string, context: string): string {
        const [iv, tag, data, extra] = value.split(':').map(v => Buffer.from(v, 'base64'));
        if (!iv || iv.length !== 12 || !tag || tag.length !== 16 || !data || extra)
            throw new Error('Credencial cifrada inválida');
        const cipher = createDecipheriv('aes-256-gcm', this.key(), iv);
        cipher.setAAD(Buffer.from(context));
        cipher.setAuthTag(tag);
        return Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8');
    }
}
