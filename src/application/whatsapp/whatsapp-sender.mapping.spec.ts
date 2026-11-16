import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import {
    templateNamespace,
    type IWhatsAppTemplateRepository,
    type MessageTemplate,
    type TemplateVariable,
} from '@/domain/whatsapp/whatsapp-template.js';
import type {
    IEvolutionClient,
    IMetaClient,
    IWhatsAppRepository,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppSenderService } from './whatsapp-sender.service.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';
import { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';
import type { WhatsAppDefaultTemplatesService } from './whatsapp-default-templates.service.js';

const company = '11111111-1111-4111-8111-111111111111';
const connections = { find: vi.fn(), lastInboundAt: vi.fn() };
const meta = { templates: vi.fn(), send: vi.fn(), sendText: vi.fn() };
const evolution = { send: vi.fn(), sendTemplate: vi.fn() };
const repo = {
    variables: vi.fn(),
    bindings: vi.fn(),
    localTemplate: vi.fn(),
    localTemplates: vi.fn(),
};
const cipher = { decrypt: () => 'token' } as unknown as ICredentialCipher;
const defaults = { bindApproved: vi.fn() };
const catalog = new WhatsAppTemplateCatalogService(
    connections as unknown as IWhatsAppRepository,
    meta as unknown as IMetaClient,
    repo as unknown as IWhatsAppTemplateRepository,
    cipher,
);
const delivery = new WhatsAppTemplateDeliveryService(
    connections as unknown as IWhatsAppRepository,
    meta as unknown as IMetaClient,
    repo as unknown as IWhatsAppTemplateRepository,
    catalog,
);
const sender = new WhatsAppSenderService(
    connections as unknown as IWhatsAppRepository,
    evolution as unknown as IEvolutionClient,
    meta as unknown as IMetaClient,
    cipher,
    { get: () => undefined } as unknown as ConfigService<Env, true>,
    delivery,
    defaults as unknown as WhatsAppDefaultTemplatesService,
);

const fields = {
    RECIPIENT_NAME: 'Maria',
    TITLE_DESCRIPTION: 'Mensalidade',
    TITLE_AMOUNT: 'R$ 10,00',
    TITLE_DUE_DATE: '15/11/2026',
};
const charge: MessageTemplate = {
    id: '900000001',
    name: `${templateNamespace(company)}cobranca`,
    language: 'pt_BR',
    category: 'UTILITY',
    status: 'APPROVED',
    bodyText: '{{1}}, {{2}} de {{3}} vence em {{4}}. Valor: {{5}}',
    headerFormat: null,
    headerText: null,
    footerText: null,
    buttons: [
        { type: 'PHONE_NUMBER', text: 'Ligar', phoneNumber: '+5511999999999' },
        { type: 'URL', text: 'Pagar', url: 'https://kontal.test/pagar/{{1}}' },
    ],
};
const mapping: TemplateVariable[] = [
    { source: 'RECIPIENT_NAME' },
    { source: 'FIXED', value: 'a parcela' },
    { source: 'TITLE_DESCRIPTION' },
    { source: 'TITLE_DUE_DATE' },
    { source: 'TITLE_AMOUNT' },
];

function connect(provider: 'META' | 'EVOLUTION') {
    connections.find.mockResolvedValue({
        id: 'conn',
        companyId: company,
        provider,
        status: 'CONNECTED',
        canSend: true,
        wabaId: '123456',
        phoneNumberId: '555',
        tokenCiphertext: 'encrypted',
        instanceName: 'instance',
    });
}

beforeEach(() => {
    vi.resetAllMocks();
    connect('META');
    meta.templates.mockResolvedValue([charge]);
    repo.variables.mockResolvedValue({ [charge.id]: mapping });
    repo.bindings.mockResolvedValue([
        { purpose: 'charge', templateId: charge.id, name: charge.name, language: 'pt_BR' },
    ]);
});

it('Meta preenche as variáveis pelo mapeamento e o link no botão, na posição do botão', async () => {
    await sender.sendPurpose(company, '11988887777', 'charge', fields, 'token-123');

    expect(meta.send).toHaveBeenCalledWith(
        '555',
        'token',
        '5511988887777',
        charge.name,
        'pt_BR',
        ['Maria', 'a parcela', 'Mensalidade', '15/11/2026', 'R$ 10,00'],
        undefined,
        [{ index: 1, text: 'token-123' }],
    );
});

it('Evolution monta a mensagem pelo mapeamento e completa a URL do botão', async () => {
    connect('EVOLUTION');
    repo.localTemplate.mockResolvedValue({ ...charge, status: 'READY', headerMedia: null });
    repo.localTemplates.mockResolvedValue([{ ...charge, status: 'READY' }]);

    await sender.sendPurpose(company, '11988887777', 'charge', fields, 'token-123');

    expect(evolution.sendTemplate).toHaveBeenCalledWith(
        'instance',
        '5511988887777',
        expect.objectContaining({
            body: 'Maria, a parcela de Mensalidade vence em 15/11/2026. Valor: R$ 10,00',
            buttons: expect.arrayContaining([
                { type: 'URL', text: 'Pagar', url: 'https://kontal.test/pagar/token-123' },
            ]),
        }),
    );
});

it('template sem mapeamento segue a ordem antiga da finalidade', async () => {
    repo.variables.mockResolvedValue({});
    meta.templates.mockResolvedValue([{ ...charge, bodyText: '{{1}} {{2}} {{3}} {{4}}' }]);

    await sender.sendPurpose(company, '11988887777', 'charge', fields, 'token-123');

    expect(meta.send).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        ['Maria', 'Mensalidade', 'R$ 10,00', '15/11/2026'],
        undefined,
        [{ index: 1, text: 'token-123' }],
    );
});

it('campo sem valor e sem alternativo impede o envio, sem chamar o provedor', async () => {
    await expect(
        sender.sendPurpose(company, '11988887777', 'charge', { ...fields, TITLE_AMOUNT: '' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(meta.send).not.toHaveBeenCalled();
});

it('conferir se dá para enviar não depende dos dados do envio', async () => {
    const invitation = {
        ...charge,
        id: '900000002',
        name: `${templateNamespace(company)}convite`,
        bodyText: '{{1}} {{2}} {{3}}',
        buttons: [{ type: 'URL' as const, text: 'Aceitar', url: 'https://kontal.test/convites' }],
    };
    meta.templates.mockResolvedValue([invitation]);
    repo.variables.mockResolvedValue({});
    repo.bindings.mockResolvedValue([
        {
            purpose: 'invitation',
            templateId: invitation.id,
            name: invitation.name,
            language: 'pt_BR',
        },
    ]);
    connections.lastInboundAt.mockResolvedValue(null);

    await expect(sender.assertCanSend(company, 'invitation', '11988887777')).resolves.toBeDefined();
});

it('Meta sem template vinculado vincula os padrões já aprovados e envia', async () => {
    const binding = {
        purpose: 'charge',
        templateId: charge.id,
        name: charge.name,
        language: 'pt_BR',
    };
    repo.bindings.mockResolvedValue([]);
    defaults.bindApproved.mockImplementation(async () => {
        repo.bindings.mockResolvedValue([binding]);
    });

    await sender.sendPurpose(company, '11988887777', 'charge', fields, 'token-123');

    expect(defaults.bindApproved).toHaveBeenCalledWith(company);
    expect(meta.send).toHaveBeenCalledOnce();
});

it('com template vinculado, não tenta vincular de novo', async () => {
    await sender.sendPurpose(company, '11988887777', 'charge', fields, 'token-123');
    expect(defaults.bindApproved).not.toHaveBeenCalled();
});
