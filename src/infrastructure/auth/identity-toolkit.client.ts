import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '@/config/env.schema.js';
import type { IIdentityToolkit } from '@/domain/auth/identity-toolkit.port.js';

const TIMEOUT_MS = 10_000;
const responseSchema = z.object({ idToken: z.string().min(1) });

/** Cliente REST do Identity Toolkit do Firebase; usa o emulador quando ele está configurado. */
@Injectable()
export class IdentityToolkitClient implements IIdentityToolkit {
    constructor(private readonly config: ConfigService<Env, true>) {}

    configured(): boolean {
        return !!this.config.get('FIREBASE_WEB_API_KEY', { infer: true });
    }

    async signInWithCustomToken(customToken: string): Promise<{ idToken: string }> {
        const key = this.config.get('FIREBASE_WEB_API_KEY', { infer: true });
        if (!key) throw new Error('FIREBASE_WEB_API_KEY não configurada.');
        const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
        const base = emulator
            ? `http://${emulator}/identitytoolkit.googleapis.com`
            : 'https://identitytoolkit.googleapis.com';
        const response = await fetch(`${base}/v1/accounts:signInWithCustomToken?key=${key}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: customToken, returnSecureToken: true }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`Identity Toolkit respondeu ${response.status}.`);
        return { idToken: responseSchema.parse(await response.json()).idToken };
    }
}
