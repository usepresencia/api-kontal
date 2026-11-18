import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import {
    EVOLUTION_CLIENT,
    META_CLIENT,
    type IEvolutionClient,
    type IMetaClient,
} from '@/domain/whatsapp/whatsapp.ports.js';

/** Provedores de WhatsApp que o ambiente permite conectar. */
@Injectable()
export class WhatsAppOptionsService {
    constructor(
        @Inject(EVOLUTION_CLIENT) private readonly evolution: IEvolutionClient,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
        private readonly config: ConfigService<Env, true>,
    ) {}

    /** Informa se a Evolution está disponível e, para a Meta, os dados do cadastro incorporado. */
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
}
