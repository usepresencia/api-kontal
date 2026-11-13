import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import {
    PARTY_CONSENT_REPOSITORY,
    type IPartyConsentRepository,
    type PartyConsentChange,
} from '@/domain/consent/party-consent.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { signUnsubscribeToken, verifyUnsubscribeToken } from '@/utils/unsubscribe-token.js';

@Injectable()
export class PartyConsentService {
    constructor(
        @Inject(PARTY_CONSENT_REPOSITORY) private readonly repository: IPartyConsentRepository,
        private readonly config: ConfigService<Env, true>,
    ) {}

    /** Grava o novo estado de consentimento da contraparte em um canal. */
    setStatus(change: PartyConsentChange): Promise<void> {
        return this.repository.set(change);
    }

    /** Links do descadastro: a página de confirmação (web) e o de um clique (API pública). */
    unsubscribeLinks(partyId: string, companyId: string): { page: string; oneClick: string } {
        const token = signUnsubscribeToken({ partyId, companyId }, this.secret());
        const web = this.config.get('KONTAL_WEB_URL', { infer: true });
        const api = this.config.get('API_PUBLIC_URL', { infer: true });
        if (!web || !api)
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'Os endereços públicos do Kontal ainda não estão configurados.',
            );
        return {
            page: `${new URL('/descadastro', web).toString()}?token=${token}`,
            oneClick: `${api.replace(/\/$/, '')}/public/consent/unsubscribe/${token}`,
        };
    }

    /** Nome da contraparte do token, para a página de confirmação. */
    async describeUnsubscribe(token: string): Promise<{ partyName: string }> {
        const party = await this.partyOfToken(token);
        return { partyName: party.name };
    }

    /** Descadastra o e-mail da contraparte do token. */
    async unsubscribeEmail(token: string): Promise<void> {
        const party = await this.partyOfToken(token);
        await this.repository.set({
            partyId: party.id,
            channel: 'EMAIL',
            status: 'OPTED_OUT',
            source: 'LINK',
        });
    }

    private async partyOfToken(token: string) {
        const subject = verifyUnsubscribeToken(token, this.secret());
        if (!subject)
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'Este link de descadastro é inválido.',
            );
        const party = await this.repository.party(subject.partyId);
        if (!party || party.companyId !== subject.companyId)
            throw new DomainError(ErrorCode.NOT_FOUND, 'Cadastro não encontrado.');
        return party;
    }

    private secret(): string {
        const key = this.config.get('ENCRYPTION_KEY', { infer: true });
        if (!key)
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'A chave de segurança do Kontal ainda não está configurada.',
            );
        return createHmac('sha256', key).update('consent-unsubscribe').digest('hex');
    }
}
