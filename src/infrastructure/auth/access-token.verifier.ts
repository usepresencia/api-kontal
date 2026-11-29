import {
    ForbiddenException,
    Injectable,
    Logger,
    ServiceUnavailableException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTokenVerifier, TokenError, type AuthenticatedPerson } from '@usepresencia/auth/api';
import type { Env } from '@/config/env.schema.js';

const AUDIENCE = 'api-kontal';
const SCOPE = 'api';

@Injectable()
export class AccessTokenVerifier {
    private readonly logger = new Logger(AccessTokenVerifier.name);
    private readonly check: (token: string) => Promise<AuthenticatedPerson>;
    private readonly firebaseProject: string;

    constructor(config: ConfigService<Env, true>) {
        this.check = createTokenVerifier({
            issuer: config.get('AUTH_ISSUER', { infer: true }),
            audience: AUDIENCE,
            scopes: [SCOPE],
        });
        this.firebaseProject = config.get('FIREBASE_PROJECT_ID', { infer: true });
    }

    /**
     * Valida o access token do auth, emitido para o projeto Firebase desta API.
     * @throws UnauthorizedException token recusado ou de outro projeto
     * @throws ForbiddenException token sem o escopo exigido
     * @throws ServiceUnavailableException chaves do auth indisponíveis
     */
    async verify(token: string): Promise<AuthenticatedPerson> {
        const person = await this.check(token).catch((error: unknown) => {
            throw this.refusal(error);
        });
        if (person.firebaseProject !== this.firebaseProject) {
            this.logger.warn('[Auth] Token de outro projeto Firebase');
            throw new UnauthorizedException('Token inválido');
        }
        return person;
    }

    private refusal(error: unknown): unknown {
        if (!(error instanceof TokenError)) return error;
        this.logger.warn(`[Auth] Token recusado: ${error.code}`);
        if (error.code === 'KEYS_UNAVAILABLE')
            return new ServiceUnavailableException(
                'Não foi possível verificar a autenticação. Tente novamente.',
            );
        if (error.code === 'INSUFFICIENT_SCOPE') return new ForbiddenException(error.message);
        return new UnauthorizedException(error.message);
    }
}
