import { describe, expect, it, vi, beforeEach } from 'vitest';
import { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';
import {
    templateNamespace,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
} from '@/domain/whatsapp/whatsapp-template.js';
import type { IMetaClient } from '@/domain/whatsapp/whatsapp.ports.js';

describe('WhatsAppDefaultTemplatesService', () => {
    const companyId = '11111111-1111-4111-8111-111111111111';
    const connectionId = '22222222-2222-4222-8222-222222222222';
    const wabaId = 'waba-123';
    const token = 'token-abc';

    let repo: {
        localTemplates: ReturnType<typeof vi.fn>;
        saveLocal: ReturnType<typeof vi.fn>;
        saveVariables: ReturnType<typeof vi.fn>;
        bind: ReturnType<typeof vi.fn>;
    };

    let meta: {
        templates: ReturnType<typeof vi.fn>;
        createTemplate: ReturnType<typeof vi.fn>;
    };

    let service: WhatsAppDefaultTemplatesService;

    beforeEach(() => {
        repo = {
            localTemplates: vi.fn(),
            saveLocal: vi.fn(),
            saveVariables: vi.fn(),
            bind: vi.fn(),
        };

        meta = {
            templates: vi.fn(),
            createTemplate: vi.fn(),
        };

        service = new WhatsAppDefaultTemplatesService(
            repo as unknown as IWhatsAppTemplateRepository,
            meta as unknown as IMetaClient,
        );
    });

    describe('seedEvolutionIfEmpty', () => {
        it('não faz nada se já existirem templates locais', async () => {
            repo.localTemplates.mockResolvedValueOnce([{ id: 'tpl-1', name: 'existente' }]);

            await service.seedEvolutionIfEmpty(companyId, connectionId);

            expect(repo.saveLocal).not.toHaveBeenCalled();
            expect(repo.bind).not.toHaveBeenCalled();
        });

        it('cria os dois templates padrão e vincula a invitation e notification', async () => {
            repo.localTemplates.mockResolvedValueOnce([]);
            repo.saveLocal
                .mockResolvedValueOnce({
                    id: 'tpl-inv',
                    name: 'convite_usuario',
                    language: 'pt_BR',
                    category: 'UTILITY',
                    status: 'READY',
                    bodyText:
                        'Olá, {{1}}! Você foi convidado(a) para acessar o Kontal da empresa *{{2}}* por {{3}}.\n\nClique no link abaixo para criar sua senha e entrar:\n{{4}}',
                    headerFormat: null,
                    headerText: null,
                    footerText: null,
                    buttons: [],
                } satisfies MessageTemplate)
                .mockResolvedValueOnce({
                    id: 'tpl-notif',
                    name: 'notificacao_contabil',
                    language: 'pt_BR',
                    category: 'UTILITY',
                    status: 'READY',
                    bodyText:
                        'Olá, {{1}}! Você tem um lançamento pendente no Kontal:\n\n*{{2}}*\n{{3}}\n\nAcesse o Kontal para mais detalhes.',
                    headerFormat: null,
                    headerText: null,
                    footerText: null,
                    buttons: [],
                } satisfies MessageTemplate);

            await service.seedEvolutionIfEmpty(companyId, connectionId);

            expect(repo.saveLocal).toHaveBeenCalledTimes(2);
            expect(repo.saveVariables).toHaveBeenCalledTimes(2);
            expect(repo.bind).toHaveBeenCalledTimes(2);

            expect(repo.bind).toHaveBeenCalledWith(connectionId, {
                purpose: 'invitation',
                templateId: 'tpl-inv',
                name: 'convite_usuario',
                language: 'pt_BR',
            });
            expect(repo.bind).toHaveBeenCalledWith(connectionId, {
                purpose: 'notification',
                templateId: 'tpl-notif',
                name: 'notificacao_contabil',
                language: 'pt_BR',
            });
        });
    });

    describe('seedMetaIfEmpty', () => {
        it('não faz nada se wabaId ou token estiverem ausentes', async () => {
            await service.seedMetaIfEmpty(companyId, connectionId, '', '');
            expect(meta.templates).not.toHaveBeenCalled();
            expect(meta.createTemplate).not.toHaveBeenCalled();
        });

        it('não submete se a empresa já possuir templates na Meta', async () => {
            const prefix = templateNamespace(companyId);
            meta.templates.mockResolvedValueOnce([
                { id: '123', name: `${prefix}outro_template`, status: 'APPROVED' },
            ]);

            await service.seedMetaIfEmpty(companyId, connectionId, wabaId, token);

            expect(meta.createTemplate).not.toHaveBeenCalled();
            expect(repo.bind).not.toHaveBeenCalled();
        });

        it('submete os dois templates padrão para aprovação na Meta e pré-vincula', async () => {
            meta.templates.mockResolvedValueOnce([]);
            meta.createTemplate
                .mockResolvedValueOnce({ id: '9001', status: 'PENDING' })
                .mockResolvedValueOnce({ id: '9002', status: 'PENDING' });

            await service.seedMetaIfEmpty(companyId, connectionId, wabaId, token);

            const prefix = templateNamespace(companyId);
            expect(meta.createTemplate).toHaveBeenCalledTimes(2);

            expect(meta.createTemplate).toHaveBeenCalledWith(
                wabaId,
                token,
                `${prefix}convite_usuario`,
                'pt_BR',
                'UTILITY',
                expect.any(Array),
            );

            expect(meta.createTemplate).toHaveBeenCalledWith(
                wabaId,
                token,
                `${prefix}notificacao_contabil`,
                'pt_BR',
                'UTILITY',
                expect.any(Array),
            );

            expect(repo.saveVariables).toHaveBeenCalledTimes(2);
            expect(repo.bind).toHaveBeenCalledTimes(2);

            expect(repo.bind).toHaveBeenCalledWith(connectionId, {
                purpose: 'invitation',
                templateId: '9001',
                name: `${prefix}convite_usuario`,
                language: 'pt_BR',
            });
            expect(repo.bind).toHaveBeenCalledWith(connectionId, {
                purpose: 'notification',
                templateId: '9002',
                name: `${prefix}notificacao_contabil`,
                language: 'pt_BR',
            });
        });
    });
});
