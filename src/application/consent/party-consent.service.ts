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
import {
    canReceive,
    type ConsentChannel,
    type ConsentSource,
    type ConsentStatus,
} from '@/domain/consent/party-consent.js';
import { signUnsubscribeToken, verifyUnsubscribeToken } from '@/utils/unsubscribe-token.js';
import { appUrl } from '@/domain/web/app-url.js';

export interface OwnerConsentInput {
    email: boolean;
    whatsapp: boolean;
    /** O dono confirmou reativar quem optou por sair por conta própria. */
    confirmOverride?: boolean;
}

export interface ConsentView {
    status: ConsentStatus;
    source: ConsentSource;
    changedAt: Date | null;
}

const CHANNELS = [
    ['email', 'EMAIL'],
    ['whatsapp', 'WHATSAPP'],
] as const satisfies readonly (readonly [keyof OwnerConsentInput, ConsentChannel])[];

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

    /** Estado atual por canal; sem registro, e-mail é presumido ativo e WhatsApp desconhecido. */
    async view(
        companyId: string,
        partyId: string,
    ): Promise<{ email: ConsentView; whatsapp: ConsentView }> {
        await this.requireOwnParty(companyId, partyId);
        return {
            email: await this.viewOf(partyId, 'EMAIL'),
            whatsapp: await this.viewOf(partyId, 'WHATSAPP'),
        };
    }

    /**
     * O dono corrige o consentimento pelos checkboxes do cadastro.
     * Reativar quem optou por sair por conta própria exige `confirmOverride`.
     * @throws DomainError NOT_FOUND, CONFLICT
     */
    async setByOwner(
        companyId: string,
        partyId: string,
        input: OwnerConsentInput,
        actorUserId: string,
    ): Promise<void> {
        await this.requireOwnParty(companyId, partyId);
        const changes: { channel: ConsentChannel; status: ConsentStatus }[] = [];
        for (const [field, channel] of CHANNELS) {
            const current = await this.viewOf(partyId, channel);
            if (input[field]) {
                if (canReceive(channel, current.status)) continue;
                const choseToLeave = current.status === 'OPTED_OUT' || current.status === 'REFUSED';
                if (choseToLeave && current.source !== 'OWNER' && !input.confirmOverride)
                    throw new DomainError(
                        ErrorCode.CONFLICT,
                        'Este cliente optou por não receber. Reativar mesmo assim?',
                    );
                changes.push({ channel, status: 'ACCEPTED' });
            } else if (canReceive(channel, current.status)) {
                changes.push({
                    channel,
                    status: channel === 'EMAIL' ? 'OPTED_OUT' : 'REFUSED',
                });
            }
        }
        for (const change of changes)
            await this.repository.set({ partyId, ...change, source: 'OWNER', actorUserId });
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
            page: `${appUrl(web, '/descadastro')}?token=${token}`,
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

    private async requireOwnParty(companyId: string, partyId: string) {
        const party = await this.repository.party(partyId);
        if (!party || party.companyId !== companyId)
            throw new DomainError(ErrorCode.NOT_FOUND, 'Cadastro não encontrado.');
    }

    private async viewOf(partyId: string, channel: ConsentChannel): Promise<ConsentView> {
        const record = await this.repository.get(partyId, channel);
        if (record)
            return { status: record.status, source: record.source, changedAt: record.changedAt };
        return {
            status: channel === 'EMAIL' ? 'ACCEPTED' : 'UNKNOWN',
            source: 'SYSTEM',
            changedAt: null,
        };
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
