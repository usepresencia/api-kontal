import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';
import { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';
import { WhatsAppTemplatesService } from './whatsapp-templates.service.js';
import { templateDraftSchema } from '@/presentation/whatsapp/whatsapp-template.schemas.js';
import {
    compatibleTemplate,
    templateNamespace,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
} from '@/domain/whatsapp/whatsapp-template.js';
import type { IWhatsAppRepository, IMetaClient } from '@/domain/whatsapp/whatsapp.ports.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
const company = '11111111-1111-4111-8111-111111111111';
const connections = { find: vi.fn() };
const meta = {
    templates: vi.fn(),
    createTemplate: vi.fn(),
    updateTemplate: vi.fn(),
    deleteTemplate: vi.fn(),
    uploadTemplateMedia: vi.fn(),
};
const repo = {
    variables: vi.fn(),
    buttonLinks: vi.fn(),
    saveButtonLinks: vi.fn(),
    saveVariables: vi.fn(),
    removeVariables: vi.fn(),
    bindings: vi.fn(),
    bind: vi.fn(),
    unbind: vi.fn(),
    removeBindings: vi.fn(),
    media: vi.fn(),
    saveMedia: vi.fn(),
    localTemplates: vi.fn(),
    localTemplate: vi.fn(),
    saveLocal: vi.fn(),
    removeLocal: vi.fn(),
};
const catalog = new WhatsAppTemplateCatalogService(
    connections as unknown as IWhatsAppRepository,
    meta as unknown as IMetaClient,
    repo as IWhatsAppTemplateRepository,
    { decrypt: () => 'token' } as unknown as ICredentialCipher,
);
let webUrl: string | undefined;
const service = new WhatsAppTemplatesService(
    meta as unknown as IMetaClient,
    repo as IWhatsAppTemplateRepository,
    catalog,
    { get: () => webUrl } as never,
);
const delivery = new WhatsAppTemplateDeliveryService(
    connections as unknown as IWhatsAppRepository,
    meta as unknown as IMetaClient,
    repo as IWhatsAppTemplateRepository,
    catalog,
    { get: () => webUrl } as never,
);
let template: MessageTemplate;
const draft = () =>
    templateDraftSchema.parse({
        name: 'convite',
        language: 'pt_BR',
        category: 'UTILITY',
        bodyText: '{{1}} {{2}} {{3}}',
        bodyExamples: ['Ana', 'Empresa', 'ana@example.com'],
    });
beforeEach(() => {
    vi.resetAllMocks();
    // Convite padrão: nome, empresa e e-mail no corpo; o botão leva o link de acesso.
    webUrl = 'https://kontal.test';
    repo.variables.mockResolvedValue({
        '123456789': [
            { source: 'RECIPIENT_NAME' },
            { source: 'COMPANY_NAME' },
            { source: 'RECIPIENT_EMAIL' },
        ],
    });
    repo.buttonLinks.mockResolvedValue({
        '123456789': [{ buttonIndex: 0, source: 'ACTION_LINK' }],
    });
    meta.createTemplate.mockResolvedValue({ id: '555555', status: 'PENDING' });
    connections.find.mockResolvedValue({
        id: 'conn',
        companyId: company,
        provider: 'META',
        status: 'CONNECTED',
        wabaId: '123456',
        tokenCiphertext: 'encrypted',
    });
    template = {
        id: '123456789',
        name: templateNamespace(company) + 'convite',
        category: 'UTILITY',
        status: 'APPROVED',
        language: 'pt_BR',
        bodyText: '{{1}} {{2}} {{3}}',
        headerFormat: null,
        headerText: null,
        footerText: null,
        buttons: [{ type: 'URL', text: 'Aceitar', url: 'https://kontal.test/{{1}}' }],
    };
    meta.templates.mockImplementation(async () => [template]);
    repo.bindings.mockResolvedValue([]);
});
it('o catálogo traz o link mapeado em cada botão de site', async () => {
    template = {
        ...template,
        buttons: [{ type: 'URL', text: 'Pagar', url: 'https://kontal.test/{{1}}' }],
    };
    repo.buttonLinks.mockResolvedValue({
        [template.id]: [{ buttonIndex: 0, source: 'PAYMENT_LINK' }],
    });
    const { templates } = await catalog.catalog(company);
    expect(templates[0].buttons[0].link).toBe('PAYMENT_LINK');
});
it('pagina somente templates do namespace da empresa', async () => {
    meta.templates.mockResolvedValue([
        template,
        { ...template, id: '222222', name: 'presencia_template' },
    ]);
    expect(
        await service.list(company, { page: 1, pageSize: 10 }, 'convite', 'APPROVED'),
    ).toMatchObject({ total: 1, items: [expect.objectContaining({ name: 'convite' })] });
});
it('recusa gerenciamento em conexões Evolution', async () => {
    connections.find.mockResolvedValue({ provider: 'EVOLUTION' });
    await expect(service.list(company, { page: 1, pageSize: 10 })).rejects.toMatchObject({
        code: 'WHATSAPP_UNAVAILABLE',
    });
    expect(meta.templates).not.toHaveBeenCalled();
});
it('monta exemplos e restringe o namespace na criação', async () => {
    await service.save(company, draft());
    expect(meta.createTemplate).toHaveBeenCalledWith(
        '123456',
        'token',
        template.name,
        'pt_BR',
        'UTILITY',
        [{ type: 'BODY', text: draft().bodyText, example: { body_text: [draft().bodyExamples] } }],
    );
});
it('botão de site vai à Meta com a URL do app, o exemplo e o link guardado', async () => {
    const created = await service.save(company, {
        ...draft(),
        buttons: [{ type: 'URL', text: 'Pagar', link: 'PAYMENT_LINK' }],
    });
    const components = meta.createTemplate.mock.calls[0][5] as Record<string, unknown>[];
    expect(components.find(c => c.type === 'BUTTONS')).toEqual({
        type: 'BUTTONS',
        buttons: [
            {
                type: 'URL',
                text: 'Pagar',
                url: 'https://kontal.test/{{1}}',
                example: ['https://kontal.test/exemplo'],
            },
        ],
    });
    expect(repo.saveButtonLinks).toHaveBeenCalledWith(company, created.id, [
        { buttonIndex: 0, source: 'PAYMENT_LINK' },
    ]);
});
it('sem o endereço do app, botão de site é recusado', async () => {
    webUrl = undefined;
    await expect(
        service.save(company, {
            ...draft(),
            buttons: [{ type: 'URL', text: 'Pagar', link: 'PAYMENT_LINK' }],
        }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(meta.createTemplate).not.toHaveBeenCalled();
});
it('edição usa o ID validado e conserva vínculos se o provedor falhar', async () => {
    meta.updateTemplate.mockRejectedValue(new Error('failed'));
    await expect(service.save(company, draft(), template.id)).rejects.toThrow();
    expect(meta.deleteTemplate).not.toHaveBeenCalled();
    expect(repo.removeBindings).not.toHaveBeenCalled();
});
it('não permite renomear o template durante a edição', async () => {
    await expect(
        service.save(company, { ...draft(), name: 'outro' }, template.id),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
});
it('remove e limpa os vínculos somente após confirmação da Meta', async () => {
    await service.remove(company, template.id);
    expect(meta.deleteTemplate).toHaveBeenCalledWith('123456', 'token', template.id, template.name);
    expect(repo.removeBindings).toHaveBeenCalledWith('conn', template.id);
});
it('seleciona apenas template aprovado e compatível com a finalidade', async () => {
    await service.bind(company, 'invitation', template.id);
    expect(repo.bind).toHaveBeenCalledWith(
        'conn',
        expect.objectContaining({ name: template.name }),
    );
    await expect(service.bind(company, 'charge', template.id)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
    });
    template.status = 'PAUSED';
    await expect(service.bind(company, 'invitation', template.id)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
    });
});
it('vincula template com qualquer quantidade de variáveis quando todas estão mapeadas', async () => {
    template = { ...template, bodyText: '{{1}} {{2}} {{3}} {{4}} {{5}}', buttons: [] };
    repo.variables.mockResolvedValue({
        [template.id]: [
            { source: 'REQUEST_TITLE' },
            { source: 'FIXED', value: 'Kontal' },
            { source: 'REQUEST_DETAIL' },
            { source: 'ACTION_LINK' },
            { source: 'REQUEST_TITLE' },
        ],
    });
    await service.bind(company, 'notification', template.id);
    expect(repo.bind).toHaveBeenCalledWith(
        'conn',
        expect.objectContaining({ purpose: 'notification', templateId: template.id }),
    );
});
it('a listagem diz em que usos cada template serve, sem restringir pelos campos', async () => {
    const page = await service.list(company, { page: 1, pageSize: 10 });
    // Tem o botão com o link do convite; sem respostas rápidas nem link de pagamento.
    expect(page.items[0].purposes).toEqual([
        'invitation',
        'notification',
        'reminder_due',
        'reminder_overdue',
        'title_created',
        'title_settled',
        'member_reminder_due',
        'member_reminder_overdue',
        'member_title_created',
        'member_title_settled',
        'member_movement_pending',
    ]);
});
it('revalida o status ao disparar e permite limpar a seleção', async () => {
    repo.bindings.mockResolvedValue([
        { purpose: 'invitation', templateId: template.id, name: template.name, language: 'pt_BR' },
    ]);
    expect(await delivery.templateFor(company, 'invitation', null)).toMatchObject({
        name: template.name,
    });
    template.status = 'REJECTED';
    await expect(delivery.templateFor(company, 'invitation', null)).rejects.toMatchObject({
        code: 'TEMPLATE_UNFILLED',
    });
    await service.bind(company, 'invitation', null);
    expect(repo.unbind).toHaveBeenCalledWith('conn', 'invitation');
});
it.each(['IMAGE', 'VIDEO', 'DOCUMENT'])(
    'não vincula template que exige mídia de %s no disparo',
    format => {
        template.headerFormat = format as MessageTemplate['headerFormat'];
        expect(compatibleTemplate(template, 'invitation')).toBe(false);
    },
);
it('não vincula componentes com parâmetros adicionais não suportados', () => {
    template.requiresExtraParameters = true;
    expect(compatibleTemplate(template, 'invitation')).toBe(false);
});
it('mídia de outra conexão não chega à criação na Meta', async () => {
    repo.media.mockResolvedValue(null);
    await expect(
        service.save(company, { ...draft(), header: { format: 'IMAGE', mediaId: 'foreign' } }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(meta.createTemplate).not.toHaveBeenCalled();
});
it('verifica assinatura do arquivo e mantém handle restrito ao servidor', async () => {
    await expect(
        service.upload(company, {
            buffer: Buffer.from('not-image'),
            mimetype: 'image/png',
            size: 9,
        }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const buffer = Buffer.from([255, 216, 255, 1]);
    meta.uploadTemplateMedia.mockResolvedValue('private-handle');
    repo.saveMedia.mockResolvedValue('media-id');
    expect(await service.upload(company, { buffer, mimetype: 'image/jpeg', size: 4 })).toEqual({
        mediaId: 'media-id',
    });
});
it.each([
    { bodyText: '{{2}}', bodyExamples: ['Example'] },
    { bodyText: '{{nome}}', bodyExamples: [] },
])('valida variáveis e exemplos antes do envio', patch => {
    expect(templateDraftSchema.safeParse({ ...draft(), ...patch }).success).toBe(false);
});
it('autenticação usa os componentes OTP sem texto customizado', async () => {
    await service.save(company, {
        ...draft(),
        category: 'AUTHENTICATION',
        bodyText: '',
        bodyExamples: [],
        securityRecommendation: true,
        codeExpirationMinutes: 10,
    });
    expect(meta.createTemplate).toHaveBeenCalledWith(
        '123456',
        'token',
        template.name,
        'pt_BR',
        'AUTHENTICATION',
        expect.arrayContaining([
            {
                type: 'BUTTONS',
                buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copiar código' }],
            },
        ]),
    );
});

it('a Meta ainda exige exemplos, mesmo que o contrato também aceite modelos locais sem exemplos', async () => {
    await expect(service.save(company, { ...draft(), bodyExamples: [] })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
    });
    expect(meta.createTemplate).not.toHaveBeenCalled();
});

describe('resolveForSend', () => {
    beforeEach(() => meta.templates.mockResolvedValue([{ ...template, buttons: [] }]));
    it('pela conversa não envia template com botão de site, que não tem como preencher o link', async () => {
        meta.templates.mockResolvedValue([template]);
        await expect(
            delivery.resolveForSend(company, template.id, ['Ana', 'Empresa', 'ana@x.com']),
        ).rejects.toMatchObject({
            code: 'VALIDATION_ERROR',
            message: expect.stringContaining('botão de site'),
        });
    });
    it('devolve o template aprovado com o texto preenchido', async () => {
        await expect(
            delivery.resolveForSend(company, template.id, ['Ana', 'Empresa', 'ana@x.com']),
        ).resolves.toMatchObject({ kind: 'META', preview: 'Ana Empresa ana@x.com' });
    });
    it('recusa parâmetros incompletos', async () => {
        await expect(
            delivery.resolveForSend(company, template.id, ['Ana', '', 'x']),
        ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });
    it('recusa template não aprovado ou de outra empresa', async () => {
        meta.templates.mockResolvedValue([{ ...template, status: 'PENDING' }]);
        await expect(
            delivery.resolveForSend(company, template.id, ['a', 'b', 'c']),
        ).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
        meta.templates.mockResolvedValue([{ ...template, name: 'outro_nome' }]);
        await expect(
            delivery.resolveForSend(company, template.id, ['a', 'b', 'c']),
        ).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
    });
});

describe('mapeamento das variáveis', () => {
    beforeEach(() => meta.templates.mockResolvedValue([template]));
    it('lista o mapeamento salvo e completa o restante como manual', async () => {
        repo.variables.mockResolvedValue({
            [template.id]: [
                { source: 'RECIPIENT_NAME', value: null, fallback: 'cliente' },
                { source: 'FIXED', value: 'https://kontal.test', fallback: null },
            ],
        });
        const page = await service.list(company, { page: 1, pageSize: 10 } as never);
        expect(page.items[0].variables).toEqual([
            { source: 'RECIPIENT_NAME', value: null, fallback: 'cliente' },
            { source: 'FIXED', value: 'https://kontal.test', fallback: null },
            { source: 'MANUAL' },
        ]);
    });
    it('grava o mapeamento no id devolvido pela Meta ao criar', async () => {
        await service.save(company, { ...draft(), variables: [{ source: 'RECIPIENT_NAME' }] });
        expect(repo.saveVariables).toHaveBeenCalledWith(company, '555555', [
            { source: 'RECIPIENT_NAME' },
            { source: 'MANUAL' },
            { source: 'MANUAL' },
        ]);
    });
    it('remove o mapeamento junto com o template', async () => {
        await service.remove(company, template.id);
        expect(repo.removeVariables).toHaveBeenCalledWith(company, template.id);
    });
});

describe('bindingStatus', () => {
    const binding = (name = template.name) => ({
        purpose: 'invitation',
        templateId: template.id,
        name,
        language: 'pt_BR',
    });
    beforeEach(() => {
        connections.find.mockResolvedValue({
            id: 'conn',
            companyId: company,
            provider: 'META',
            status: 'CONNECTED',
            canSend: true,
            wabaId: '123456',
            tokenCiphertext: 'encrypted',
        });
        meta.templates.mockResolvedValue([template]);
    });
    it('informa o template aprovado e compatível escolhido para convites', async () => {
        repo.bindings.mockResolvedValue([binding()]);
        await expect(delivery.bindingStatus(company, 'invitation')).resolves.toEqual({
            state: 'READY',
            provider: 'META',
            templateName: 'convite',
            canSend: true,
        });
    });
    it('na API oficial sem template escolhido não permite o envio', async () => {
        repo.bindings.mockResolvedValue([]);
        await expect(delivery.bindingStatus(company, 'invitation')).resolves.toMatchObject({
            state: 'NO_TEMPLATE',
            canSend: false,
        });
    });
    it('na Evolution sem template escolhido o envio segue com o texto padrão', async () => {
        connections.find.mockResolvedValue({
            id: 'conn',
            companyId: company,
            provider: 'EVOLUTION',
            status: 'CONNECTED',
            canSend: true,
        });
        repo.bindings.mockResolvedValue([]);
        await expect(delivery.bindingStatus(company, 'invitation')).resolves.toMatchObject({
            state: 'NO_TEMPLATE',
            canSend: true,
        });
    });
    it('marca como inválido o template que deixou de ser aprovado', async () => {
        repo.bindings.mockResolvedValue([binding()]);
        meta.templates.mockResolvedValue([{ ...template, status: 'REJECTED' }]);
        await expect(delivery.bindingStatus(company, 'invitation')).resolves.toMatchObject({
            state: 'INVALID',
            canSend: false,
        });
    });
    it('sem conexão ativa informa que não há como enviar', async () => {
        connections.find.mockResolvedValue(null);
        await expect(delivery.bindingStatus(company, 'invitation')).resolves.toMatchObject({
            state: 'NO_CONNECTION',
            canSend: false,
        });
    });
});
