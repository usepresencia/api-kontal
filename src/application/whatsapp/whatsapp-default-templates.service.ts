import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    WHATSAPP_TEMPLATE_REPOSITORY,
    compatibleTemplate,
    templateNamespace,
    type IWhatsAppTemplateRepository,
    type TemplateDraft,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import { META_CLIENT, type IMetaClient } from '@/domain/whatsapp/whatsapp.ports.js';

/**
 * Template padrão de convite de usuário.
 * Variáveis (4): {{1}} nome do convidado, {{2}} nome da empresa,
 *                {{3}} nome de quem convidou, {{4}} link de acesso.
 */
const INVITATION_DRAFT: TemplateDraft = {
    name: 'convite_usuario',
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
 * Template padrão de notificação contábil.
 * Variáveis (3): {{1}} nome do destinatário, {{2}} título do lançamento,
 *                {{3}} detalhe (valor/vencimento).
 */
const NOTIFICATION_DRAFT: TemplateDraft = {
    name: 'notificacao_contabil',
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
 * Cria ou submete os templates padrão do Kontal na primeira conexão (Evolution ou Meta),
 * vinculando-os automaticamente aos propósitos de convite e notificação.
 * É idempotente: não recria templates já existentes.
 */
@Injectable()
export class WhatsAppDefaultTemplatesService {
    private readonly logger = new Logger(WhatsAppDefaultTemplatesService.name);

    constructor(
        @Inject(WHATSAPP_TEMPLATE_REPOSITORY)
        private readonly repository: IWhatsAppTemplateRepository,
        @Inject(META_CLIENT)
        private readonly meta: IMetaClient,
    ) {}

    /**
     * Chame após uma conexão Evolution mudar para CONNECTED.
     * Verifica se já há templates locais; se não houver, cria os padrões e vincula.
     */
    async seedEvolutionIfEmpty(companyId: string, connectionId: string): Promise<void> {
        const existing = await this.repository.localTemplates(companyId);
        if (existing.length > 0) return;

        this.logger.log(
            `[WhatsApp] Primeira conexão Evolution detectada para a empresa ${companyId}. Criando templates padrão.`,
        );

        for (const { draft, purpose } of DEFAULT_TEMPLATES) {
            try {
                const template = await this.repository.saveLocal(companyId, draft);
                await this.repository.saveVariables(companyId, template.id, draft.variables ?? []);

                if (compatibleTemplate(template, purpose, 'EVOLUTION')) {
                    await this.repository.bind(connectionId, {
                        purpose,
                        templateId: template.id,
                        name: template.name,
                        language: template.language,
                    });
                    this.logger.log(
                        `[WhatsApp] Template padrão Evolution "${draft.name}" criado e vinculado ao propósito "${purpose}".`,
                    );
                } else {
                    this.logger.warn(
                        `[WhatsApp] Template padrão Evolution "${draft.name}" criado mas não compatível para vincular ao propósito "${purpose}".`,
                    );
                }
            } catch (error) {
                this.logger.error(
                    `[WhatsApp] Falha ao criar template padrão Evolution "${draft.name}" para a empresa ${companyId}: ${String(error)}`,
                );
            }
        }
    }

    /**
     * Chame após uma conexão Meta mudar para CONNECTED.
     * Verifica se já há templates da empresa na Meta; se não houver, submete para aprovação e pré-vincula.
     */
    async seedMetaIfEmpty(
        companyId: string,
        connectionId: string,
        wabaId: string,
        token: string,
    ): Promise<void> {
        if (!wabaId || !token) return;

        try {
            const existing = (await this.meta.templates(wabaId, token)).filter(t =>
                t.name.startsWith(templateNamespace(companyId)),
            );
            if (existing.length > 0) return;
        } catch (error) {
            this.logger.warn(
                `[WhatsApp] Não foi possível verificar templates existentes na Meta para a empresa ${companyId}: ${String(error)}`,
            );
            return;
        }

        this.logger.log(
            `[WhatsApp] Primeira conexão Meta detectada para a empresa ${companyId}. Submetendo templates padrão para aprovação.`,
        );

        for (const { draft, purpose } of DEFAULT_TEMPLATES) {
            try {
                const fullName = templateNamespace(companyId) + draft.name;
                const components: Record<string, unknown>[] = [
                    {
                        type: 'BODY',
                        text: draft.bodyText,
                        example: { body_text: [draft.bodyExamples] },
                    },
                ];

                const created = await this.meta.createTemplate(
                    wabaId,
                    token,
                    fullName,
                    draft.language,
                    draft.category,
                    components,
                );

                await this.repository.saveVariables(companyId, created.id, draft.variables ?? []);

                await this.repository.bind(connectionId, {
                    purpose,
                    templateId: created.id,
                    name: fullName,
                    language: draft.language,
                });

                this.logger.log(
                    `[WhatsApp] Template padrão "${fullName}" submetido à Meta e vinculado ao propósito "${purpose}" (status: ${created.status}).`,
                );
            } catch (error) {
                this.logger.error(
                    `[WhatsApp] Falha ao submeter template padrão "${draft.name}" à Meta para a empresa ${companyId}: ${String(error)}`,
                );
            }
        }
    }
}
