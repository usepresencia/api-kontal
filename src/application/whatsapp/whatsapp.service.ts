import { Inject, Injectable } from '@nestjs/common';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import {
    EVOLUTION_CLIENT,
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    WHATSAPP_ROUTER,
    type IEvolutionClient,
    type IMetaClient,
    type IWhatsAppRepository,
    type IWhatsAppRouter,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { ownConnection, toWhatsAppView } from './whatsapp-connection.shared.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';

export { toWhatsAppView };

/** Consulta, atualiza e remove a conexão de WhatsApp da empresa. */
@Injectable()
export class WhatsAppService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_ROUTER) private readonly router: IWhatsAppRouter,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}

    async list(companyId: string) {
        const row = await this.repo.find(companyId);
        return row ? [toWhatsAppView(row)] : [];
    }
    /** Confere o estado da conexão no provedor e atualiza o registro. */
    async refresh(companyId: string, id: string) {
        const row = await ownConnection(this.repo, companyId, id);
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
                this.defaults.provisionOnConnect(companyId, row.status, refreshed.status);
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
            this.defaults.provisionOnConnect(companyId, row.status, checked.status);
            return toWhatsAppView(checked);
        } finally {
            await this.repo.release(companyId, id);
        }
    }
    /** Desconecta no provedor e remove a conexão local. */
    async disconnect(companyId: string, id: string) {
        const row = await ownConnection(this.repo, companyId, id);
        await this.repo.claim(companyId, id);
        try {
            if (row.provider === 'EVOLUTION') await this.evolution.disconnect(row.instanceName!);
            else if (row.phoneNumberId) await this.router.release(row.id, row.phoneNumberId);
            await this.repo.remove(companyId, id);
        } finally {
            await this.repo.release(companyId, id);
        }
    }
}
