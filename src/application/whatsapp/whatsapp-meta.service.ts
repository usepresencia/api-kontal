import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import { notConfigured, unavailable } from '@/domain/whatsapp/whatsapp-errors.js';
import {
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    WHATSAPP_ROUTER,
    type IMetaClient,
    type IWhatsAppRepository,
    type IWhatsAppRouter,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { ownConnection, toWhatsAppView } from './whatsapp-connection.shared.js';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';

/** Conexão do WhatsApp pela Meta: autorização do cadastro incorporado e ativação do número. */
@Injectable()
export class WhatsAppMetaService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly repo: IWhatsAppRepository,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_ROUTER) private readonly router: IWhatsAppRouter,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly defaults: WhatsAppDefaultTemplatesService,
    ) {}

    async authorizeMeta(companyId: string, userId: string) {
        if (!this.meta.configured() || !this.cipher.configured()) throw notConfigured();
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
        const row = await ownConnection(this.repo, companyId, input.connectionId);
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
            await this.router.claim(row.id, companyId, identity.phoneId, identity.wabaId);
            const health = await this.meta.activate(identity, pin);
            const activated = await this.repo.update(companyId, row.id, {
                status: health.connected ? 'CONNECTED' : 'ERROR',
                canSend: health.canSend,
                blockers: health.blockers,
                qualityRating: health.qualityRating,
                checkedAt: new Date(),
            });
            this.defaults.provisionOnConnect(companyId, row.status, activated.status);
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
}
