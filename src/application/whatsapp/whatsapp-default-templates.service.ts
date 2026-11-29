import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { DEFAULT_AUTO_REPLIES, defaultTemplates } from '@/domain/whatsapp/default-templates.js';
import {
    WHATSAPP_AUTO_REPLY_REPOSITORY,
    type IWhatsAppAutoReplyRepository,
} from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    compatibleTemplate,
    templateNamespace,
    type IWhatsAppTemplateRepository,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';
import { WhatsAppTemplatesService } from './whatsapp-templates.service.js';

/** Cria os templates e respostas padrão ao conectar o WhatsApp e vincula os que já estão prontos. */
@Injectable()
export class WhatsAppDefaultTemplatesService {
    private readonly logger = new Logger(WhatsAppDefaultTemplatesService.name);

    constructor(
        private readonly catalogs: WhatsAppTemplateCatalogService,
        private readonly templates: WhatsAppTemplatesService,
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        @Inject(WHATSAPP_AUTO_REPLY_REPOSITORY)
        private readonly replies: IWhatsAppAutoReplyRepository,
        private readonly config: ConfigService<Env, true>,
    ) {}

    /** Templates padrão com os links do app configurado. */
    private defaults() {
        return defaultTemplates(this.config.get('KONTAL_WEB_URL', { infer: true }));
    }

    /** Ao conectar pela primeira vez, cria os templates e respostas padrão sem travar a conexão. */
    provisionOnConnect(companyId: string, previous: string, current: string): void {
        if (current !== 'CONNECTED' || previous === 'CONNECTED') return;
        void this.provision(companyId).catch(() =>
            this.logger.warn('Não foi possível preparar os templates padrão.'),
        );
    }

    /** Idempotente: o que a empresa já tem, inclusive editado, não é recriado nem sobrescrito. */
    async provision(companyId: string): Promise<void> {
        const { templates: existing } = await this.catalogs.catalog(companyId);
        const names = new Set(existing.map(template => this.plainName(companyId, template.name)));
        for (const { draft } of this.defaults()) {
            if (names.has(draft.name)) continue;
            try {
                await this.templates.save(companyId, draft);
            } catch {
                this.logger.warn(`Não foi possível criar o template padrão ${draft.name}.`);
            }
        }
        await this.replies.seedMissing(companyId, DEFAULT_AUTO_REPLIES);
        await this.bindApproved(companyId);
    }

    /** Vincula cada finalidade sem vínculo ao template padrão, se ele já estiver pronto. */
    async bindApproved(companyId: string): Promise<void> {
        const { row, templates } = await this.catalogs.catalog(companyId);
        const bound = await this.repository.bindings(row.id);
        for (const { purpose, draft } of this.defaults()) {
            if (bound.some(binding => binding.purpose === purpose)) continue;
            const template = templates.find(
                candidate => this.plainName(companyId, candidate.name) === draft.name,
            );
            if (!template || !compatibleTemplate(template, purpose, row.provider)) continue;
            await this.templates.bind(companyId, purpose, template.id);
        }
    }

    private plainName(companyId: string, name: string): string {
        const prefix = templateNamespace(companyId);
        return name.startsWith(prefix) ? name.slice(prefix.length) : name;
    }
}
