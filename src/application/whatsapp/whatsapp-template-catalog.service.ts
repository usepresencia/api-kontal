import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    templateNamespace,
    type IWhatsAppTemplateRepository,
} from '@/domain/whatsapp/whatsapp-template.js';
import {
    META_CLIENT,
    WHATSAPP_REPOSITORY,
    type IMetaClient,
    type IWhatsAppRepository,
} from '@/domain/whatsapp/whatsapp.ports.js';

/** Resolve a conexão da empresa e o catálogo de templates do provedor ativo. */
@Injectable()
export class WhatsAppTemplateCatalogService {
    constructor(
        @Inject(WHATSAPP_REPOSITORY) private readonly connections: IWhatsAppRepository,
        @Inject(META_CLIENT) private readonly meta: IMetaClient,
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        @Inject(CREDENTIAL_CIPHER) private readonly cipher: ICredentialCipher,
    ) {}
    /** Conexão conectada da empresa, com o WABA e o token da Meta quando houver. */
    async context(companyId: string) {
        const row = await this.connections.find(companyId);
        if (
            !row ||
            row.status !== 'CONNECTED' ||
            (row.provider === 'META' && (!row.wabaId || !row.tokenCiphertext))
        )
            throw new DomainError(
                ErrorCode.WHATSAPP_UNAVAILABLE,
                'Conecte o WhatsApp da empresa para gerenciar templates.',
            );
        return {
            row,
            wabaId: row.wabaId ?? '',
            token:
                row.provider === 'META'
                    ? this.cipher.decrypt(row.tokenCiphertext!, `${companyId}:${row.id}`)
                    : '',
        };
    }
    /** Templates da empresa no provedor ativo, cada um com o mapeamento das variáveis. */
    async catalog(companyId: string) {
        const context = await this.context(companyId);
        const templates =
            context.row.provider === 'EVOLUTION'
                ? await this.repository.localTemplates(companyId)
                : (await this.meta.templates(context.wabaId, context.token)).filter(t =>
                      t.name.startsWith(templateNamespace(companyId)),
                  );
        const [mappings, links] = await Promise.all([
            this.repository.variables(companyId),
            this.repository.buttonLinks(companyId),
        ]);
        return {
            ...context,
            templates: templates.map(template => ({
                ...template,
                variables: mappings[template.id],
                buttons: template.buttons.map((button, index) => {
                    const link = links[template.id]?.find(item => item.buttonIndex === index);
                    return link ? { ...button, link: link.source } : button;
                }),
            })),
        };
    }
    /** Token da Meta da conexão, decifrado. */
    tokenOf(row: { id: string; companyId: string; tokenCiphertext: string | null }) {
        return this.cipher.decrypt(row.tokenCiphertext!, `${row.companyId}:${row.id}`);
    }
}
