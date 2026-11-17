import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import {
    EMAIL_ACCESS_REPOSITORY,
    type IEmailAccessRepository,
} from '@/domain/auth/email-access.repository.interface.js';
import type { IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import { IDENTITY_TOOLKIT, type IIdentityToolkit } from '@/domain/auth/identity-toolkit.port.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { appUrl } from '@/domain/web/app-url.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const allowedPath = (path: string) =>
    path === '/home' ||
    path === '/meu-perfil?secao=notificacoes&painel=preferencias' ||
    /^\/operacoes\/titulos\/[A-Za-z0-9-]+$/.test(path);

@Injectable()
export class EmailAccessService {
    constructor(
        @Inject(EMAIL_ACCESS_REPOSITORY) private readonly repository: IEmailAccessRepository,
        @Inject(FIREBASE_ACCOUNTS) private readonly accounts: IFirebaseAccounts,
        @Inject(IDENTITY_TOOLKIT) private readonly toolkit: IIdentityToolkit,
        private readonly config: ConfigService<Env, true>,
    ) {}

    async link(userId: string, email: string, companyId: string, path: string): Promise<string> {
        const base = this.config.get('KONTAL_WEB_URL', { infer: true });
        if (!base || !this.toolkit.configured())
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'O acesso por e-mail não está configurado.',
            );
        if (!allowedPath(path)) throw new Error('Destino de e-mail inválido.');
        const token = randomBytes(32).toString('base64url');
        await this.repository.create({
            tokenHash: hash(token),
            userId,
            email,
            companyId,
            path,
            expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        });
        // Fragmento não é enviado em requisições HTTP nem em cabeçalhos Referer.
        return `${appUrl(base, '/acesso-email')}#token=${token}`;
    }

    async session(token: string) {
        const unavailable = () =>
            new DomainError(
                ErrorCode.UNAUTHORIZED,
                'Este link expirou ou já foi usado. Entre pelo login do Kontal.',
            );
        if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw unavailable();
        if (!this.toolkit.configured())
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'O acesso por e-mail não está configurado.',
            );
        const grant = await this.repository.consume(hash(token), new Date());
        if (!grant || !allowedPath(grant.path)) throw unavailable();
        const account = await this.accounts.findByEmail(grant.email);
        if (!account || account.uid !== grant.firebaseUid) throw unavailable();
        const session = await this.toolkit.signInWithCustomToken(
            await this.accounts.customToken(account.uid),
        );
        return { ...session, companyId: grant.companyId, path: grant.path };
    }
}
