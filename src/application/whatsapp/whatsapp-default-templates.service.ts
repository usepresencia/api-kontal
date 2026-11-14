import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    compatibleTemplate,
    type IWhatsAppTemplateRepository,
    type TemplateDraft,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WHATSAPP_REPOSITORY, type IWhatsAppRepository } from '@/domain/whatsapp/whatsapp.ports.js';

/**
 * Template padrão de convite de usuário (Evolution).
 * Variáveis (4): {{1}} nome do convidado, {{2}} nome da empresa,
 *                {{3}} nome de quem convidou, {{4}} link de acesso.
 */
const INVITATION_DRAFT: TemplateDraft = {
    name: 'kontal_convite_usuario',
    language: 'pt_BR',
    category: 'UTILITY',
    bodyText:
        'Olá, {{1}}! Você foi convidado(a) para acessar o Kontal da empresa *{{2}}* por {{3}}.\n\nClique no link abaixo para criar sua senha e entrar:\n{{4}}',
    bodyExamples: [
        'João Silva',
        'Presencia Ltda',
        'Maria Santos',
        'https://app.kontal.com.br/convite/xxx',
    ],
    buttons: [],
    variables: [
        { source: 'RECIPIENT_NAME' },
        { source: 'MANUAL', value: 'Empresa' },
        { source: 'MANUAL', value: 'Administrador' },
        { source: 'MANUAL', value: 'https://app.kontal.com.br' },
    ],
};

/**
 * Template padrão de notificação contábil (Evolution).
 * Variáveis (3): {{1}} nome do destinatário, {{2}} título do lançamento,
 *                {{3}} detalhe (valor/vencimento).
 */
const NOTIFICATION_DRAFT: TemplateDraft = {
    name: 'kontal_notificacao_contabil',
    language: 'pt_BR',
    category: 'UTILITY',
    bodyText:
        'Olá, {{1}}! Você tem um lançamento pendente no Kontal:\n\n*{{2}}*\n{{3}}\n\nAcesse o Kontal para mais detalhes.',
    bodyExamples: ['João Silva', 'Fatura Março/2026', 'Vencimento: 31/03/2026 — R$ 1.500,00'],
    buttons: [],
    variables: [
        { source: 'RECIPIENT_NAME' },
        { source: 'REQUEST_TITLE' },
        { source: 'REQUEST_DETAIL' },
    ],
};

const DEFAULT_TEMPLATES: Array<{ draft: TemplateDraft; purpose: TemplatePurpose }> = [
    { draft: INVITATION_DRAFT, purpose: 'invitation' },
    { draft: NOTIFICATION_DRAFT, purpose: 'notification' },
];

/**
 * Cria os templates padrão do Kontal na primeira conexão Evolution da empresa,
 * vinculando-os automaticamente aos propósitos de convite e notificação.
 * É idempotente: não recria templates já existentes com o mesmo nome.
 */
@Injectable()
export class WhatsAppDefaultTemplatesService {
    private readonly logger = new Logger(WhatsAppDefaultTemplatesService.name);

    constructor(
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        @Inject(WHATSAPP_REPOSITORY)
        private readonly connections: IWhatsAppRepository,
    ) {}

    /**
     * Chame após uma conexão Evolution mudar para CONNECTED.
     * Verifica se já há templates locais; se não houver, cria os padrões e vincula.
     */
    async seedIfEmpty(companyId: string, connectionId: string): Promise<void> {
        const existing = await this.repository.localTemplates(companyId);
        if (existing.length > 0) return;

        this.logger.log(
            `[WhatsApp] Primeira conexão Evolution detectada para a empresa ${companyId}. Criando templates padrão.`,
        );

        for (const { draft, purpose } of DEFAULT_TEMPLATES) {
            try {
                const template = await this.repository.saveLocal(companyId, draft);
                await this.repository.saveVariables(companyId, template.id, draft.variables ?? []);

                // Vincula automaticamente se o template for compatível.
                if (compatibleTemplate(template, purpose, 'EVOLUTION')) {
                    await this.repository.bind(connectionId, {
                        purpose,
                        templateId: template.id,
                        name: template.name,
                        language: template.language,
                    });
                    this.logger.log(
                        `[WhatsApp] Template padrão "${draft.name}" criado e vinculado ao propósito "${purpose}".`,
                    );
                } else {
                    this.logger.warn(
                        `[WhatsApp] Template padrão "${draft.name}" criado mas não é compatível para vincular ao propósito "${purpose}".`,
                    );
                }
            } catch (error) {
                // Não bloqueia a conexão em caso de falha no seed.
                this.logger.error(
                    `[WhatsApp] Falha ao criar template padrão "${draft.name}" para a empresa ${companyId}: ${String(error)}`,
                );
            }
        }
    }
}
