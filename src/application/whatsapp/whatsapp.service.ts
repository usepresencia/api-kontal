import { Inject, Injectable, Logger } from '@nestjs/common';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    EVOLUTION_CLIENT,
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    WHATSAPP_ROUTER,
    type IEvolutionClient,
    type IMetaClient,
    type IWhatsAppRepository,
    type IWhatsAppRouter,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import {
    notConfigured,
    ProviderRequestError,
    unavailable,
} from '@/domain/whatsapp/whatsapp-errors.js';

export function toWhatsAppView(row: WhatsAppConnection) {
    return {
        id: row.id,
        provider: row.provider,
        status: row.status,
        phoneNumber: row.phoneNumber,
        displayName: row.displayName,
        canSend: row.canSend,
        blockers: Array.isArray(row.blockers)
            ? row.blockers
                  .filter((v): v is string => typeof v === 'string')
                  .map(v => v.slice(0, 250))
            : [],
        qualityRating: row.qualityRating,
        checkedAt: row.checkedAt,
        connectedAt: row.createdAt,
    };
}
@Injectable()
export class WhatsAppService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_ROUTER) private readonly router: IWhatsAppRouter,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly config: ConfigService<Env, true>,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}
    private readonly logger = new Logger(WhatsAppService.name);
    /** Ao conectar pela primeira vez, cria os templates e respostas padrão sem travar a conexão. */
    private provisionDefaults(companyId: string, previous: string, current: string) {
        if (current !== 'CONNECTED' || previous === 'CONNECTED') return;
        void this.defaults
            .provision(companyId)
            .catch(() => this.logger.warn('Não foi possível preparar os templates padrão.'));
    }
    options() {
        const metaAvailable = this.meta.configured() && this.cipher.configured();
        return {
            evolutionAvailable: this.evolution.configured(),
            meta: metaAvailable
                ? {
                      appId: this.config.get('META_APP_ID', { infer: true })!,
                      configId: this.config.get('META_CONFIG_ID', { infer: true })!,
                      version: this.config.get('META_GRAPH_VERSION', { infer: true }),
                  }
                : null,
        };
    }
    async list(companyId: string) {
        const row = await this.repo.find(companyId);
        return row ? [toWhatsAppView(row)] : [];
    }
    private async own(companyId: string, id: string) {
        const row = await this.repo.find(companyId);
        if (!row || row.id !== id)
            throw new DomainError(ErrorCode.NOT_FOUND, 'Conexão WhatsApp não encontrada.');
        return row;
    }
    evolutionSecret(row: WhatsAppConnection): string {
        const secret = this.config.get('EVOLUTION_WEBHOOK_SECRET', { infer: true });
        if (!secret) throw notConfigured();
        return createHmac('sha256', secret)
            .update(`kontal:${row.companyId}:${row.id}`)
            .digest('hex');
    }
    async startEvolution(companyId: string) {
        if (!this.evolution.configured()) throw notConfigured();
        const existing = await this.repo.find(companyId);
        if (existing?.provider === 'EVOLUTION') return this.qr(companyId, existing.id);
        const row = await this.repo.reserve(companyId, 'EVOLUTION');
        await this.repo.claim(companyId, row.id);
        try {
            const callback = `${this.config.get('API_PUBLIC_URL', { infer: true })!.replace(/\/$/, '')}/webhooks/whatsapp/evolution/${row.id}`;
            const qr = await this.evolution.create(
                row.instanceName!,
                callback,
                this.evolutionSecret(row),
            );
            await this.repo.update(companyId, row.id, {
                status: 'PENDING',
                checkedAt: new Date(),
                canSend: false,
                blockers: [],
            });
            return { connectionId: row.id, qrCodeBase64: qr };
        } catch (error) {
            await this.repo.update(companyId, row.id, {
                status: 'ERROR',
                canSend: false,
                blockers: ['Não foi possível iniciar a conexão. Tente novamente.'],
            });
            throw error;
        } finally {
            await this.repo.release(companyId, row.id);
        }
    }
    async qr(companyId: string, id: string) {
        const row = await this.own(companyId, id);
        if (row.provider !== 'EVOLUTION') throw unavailable();
        await this.repo.claim(companyId, id);
        try {
            let state;
            try {
                state = await this.evolution.state(row.instanceName!);
            } catch (error) {
                if (!(error instanceof ProviderRequestError) || error.httpStatus !== 404)
                    throw error;
            }
            if (state?.connected) {
                const connected = await this.repo.update(companyId, id, {
                    status: 'CONNECTED',
                    canSend: true,
                    phoneNumber: state.phone,
                    displayName: state.name,
                    checkedAt: new Date(),
                    blockers: [],
                });
                this.provisionDefaults(companyId, row.status, connected.status);
                return {
                    connectionId: id,
                    qrCodeBase64: null,
                    connection: toWhatsAppView(connected),
                };
            }
            const callback = `${this.config.get('API_PUBLIC_URL', { infer: true })!.replace(/\/$/, '')}/webhooks/whatsapp/evolution/${row.id}`;
            let qr: string;
            try {
                await this.evolution.setWebhook(
                    row.instanceName!,
                    callback,
                    this.evolutionSecret(row),
                );
                qr = await this.evolution.qr(row.instanceName!);
            } catch (error) {
                if (!(error instanceof ProviderRequestError) || error.httpStatus !== 404)
                    throw error;
                qr = await this.evolution.create(
                    row.instanceName!,
                    callback,
                    this.evolutionSecret(row),
                );
            }
            await this.repo.update(companyId, id, {
                status: 'PENDING',
                canSend: false,
                checkedAt: new Date(),
                blockers: [],
            });
            return { connectionId: id, qrCodeBase64: qr };
        } finally {
            await this.repo.release(companyId, id);
        }
    }
    async authorizeMeta(companyId: string, userId: string) {
        if (!this.options().meta) throw notConfigured();
        const row = await this.repo.reserve(companyId, 'META');
        const state = randomBytes(32).toString('hex');
        await this.repo.setAuthorization(
            companyId,
            row.id,
            userId,
            createHash('sha256').update(state).digest('hex'),
            new Date(Date.now() + 10 * 60_000),
        );
        return { connectionId: row.id, state };
    }
    async connectMeta(
        companyId: string,
        userId: string,
        input: {
            connectionId: string;
            state: string;
            code: string;
            phoneNumberId: string;
            wabaId: string;
        },
    ) {
        const row = await this.own(companyId, input.connectionId);
        if (row.provider !== 'META') throw unavailable();
        await this.repo.claim(companyId, row.id);
        let authorized = false;
        try {
            await this.repo.consumeAuthorization(
                companyId,
                row.id,
                userId,
                createHash('sha256').update(input.state).digest('hex'),
            );
            authorized = true;
            const identity = await this.meta.identify(
                input.code,
                input.phoneNumberId,
                input.wabaId,
            );
            if (row.phoneNumberId && row.phoneNumberId !== identity.phoneId)
                throw new DomainError(
                    ErrorCode.WHATSAPP_UNAVAILABLE,
                    'Desconecte o número atual antes de conectar outro número da Meta.',
                );
            const context = `${companyId}:${row.id}`;
            const pin = row.pinCiphertext
                ? this.cipher.decrypt(row.pinCiphertext, context)
                : String(randomInt(100000, 1000000));
            await this.repo.update(companyId, row.id, {
                phoneNumberId: identity.phoneId,
                wabaId: identity.wabaId,
                phoneNumber: identity.phone,
                displayName: identity.name,
                tokenCiphertext: this.cipher.encrypt(identity.token, context),
                pinCiphertext: this.cipher.encrypt(pin, context),
            });
            // Reserva o número no roteador compartilhado.
            await this.router.claim(row.id, companyId, identity.phoneId, identity.wabaId);
            const health = await this.meta.activate(identity, pin);
            const activated = await this.repo.update(companyId, row.id, {
                status: health.connected ? 'CONNECTED' : 'ERROR',
                canSend: health.canSend,
                blockers: health.blockers,
                qualityRating: health.qualityRating,
                checkedAt: new Date(),
            });
            this.provisionDefaults(companyId, row.status, activated.status);
            return toWhatsAppView(activated);
        } catch (error) {
            if (authorized)
                await this.repo.update(companyId, row.id, {
                    status: 'ERROR',
                    canSend: false,
                    blockers: [
                        'A Meta não confirmou a ativação. Verifique as permissões do número e reconecte.',
                    ],
                });
            throw error;
        } finally {
            await this.repo.release(companyId, row.id);
        }
    }
    async refresh(companyId: string, id: string) {
        const row = await this.own(companyId, id);
        await this.repo.claim(companyId, id);
        try {
            if (row.provider === 'EVOLUTION') {
                const state = await this.evolution.state(row.instanceName!);
                const refreshed = await this.repo.update(companyId, id, {
                    status: state.connected ? 'CONNECTED' : 'DISCONNECTED',
                    canSend: state.connected,
                    phoneNumber: state.phone,
                    displayName: state.name,
                    checkedAt: new Date(),
                    blockers: [],
                });
                this.provisionDefaults(companyId, row.status, refreshed.status);
                return toWhatsAppView(refreshed);
            }
            if (!row.tokenCiphertext || !row.phoneNumberId) return toWhatsAppView(row);
            const health = await this.meta.health(
                row.phoneNumberId,
                this.cipher.decrypt(row.tokenCiphertext, `${companyId}:${id}`),
            );
            const checked = await this.repo.update(companyId, id, {
                status: health.connected ? 'CONNECTED' : 'ERROR',
                canSend: health.canSend,
                blockers: health.blockers,
                qualityRating: health.qualityRating,
                checkedAt: new Date(),
            });
            this.provisionDefaults(companyId, row.status, checked.status);
            return toWhatsAppView(checked);
        } finally {
            await this.repo.release(companyId, id);
        }
    }
    async disconnect(companyId: string, id: string) {
        const row = await this.own(companyId, id);
        await this.repo.claim(companyId, id);
        try {
            if (row.provider === 'EVOLUTION') await this.evolution.disconnect(row.instanceName!);
            else if (row.phoneNumberId) await this.router.release(row.id, row.phoneNumberId);
            // Remove só a conexão local; a assinatura do WABA e os tokens ficam intactos.
            await this.repo.remove(companyId, id);
        } finally {
            await this.repo.release(companyId, id);
        }
    }
}
