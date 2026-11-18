import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import {
    EVOLUTION_CLIENT,
    WHATSAPP_REPOSITORY,
    type IEvolutionClient,
    type IWhatsAppRepository,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import {
    notConfigured,
    ProviderRequestError,
    unavailable,
} from '@/domain/whatsapp/whatsapp-errors.js';
import { ownConnection, toWhatsAppView } from './whatsapp-connection.shared.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';

/** Conexão do WhatsApp pela Evolution: início, QR code e segredo do webhook. */
@Injectable()
export class WhatsAppEvolutionService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        private readonly config: ConfigService<Env, true>,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}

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
        const row = await ownConnection(this.repo, companyId, id);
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
                this.defaults.provisionOnConnect(companyId, row.status, connected.status);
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
}
