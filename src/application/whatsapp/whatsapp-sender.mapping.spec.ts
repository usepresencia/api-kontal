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
    buttonLinks: vi.fn(),
    bindings: vi.fn(),
    localTemplate: vi.fn(),
    localTemplates: vi.fn(),
};
const cipher = { decrypt: () => 'token' } as unknown as ICredentialCipher;
const defaults = { bindApproved: vi.fn() };
const config = { get: () => 'https://kontal.test' } as unknown as ConfigService<Env, true>;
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
    config,
);
const sender = new WhatsAppSenderService(
    connections as unknown as IWhatsAppRepository,
    evolution as unknown as IEvolutionClient,
    meta as unknown as IMetaClient,
    cipher,
    delivery,
    defaults as unknown as WhatsAppDefaultTemplatesService,
);

const fields = {
    RECIPIENT_NAME: 'Maria',
    TITLE_DESCRIPTION: 'Mensalidade',
    TITLE_AMOUNT: 'R$ 10,00',
    TITLE_DUE_DATE: '15/11/2026',
    PAYMENT_LINK: 'https://kontal.test/pagar/token-123',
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
        { type: 'URL', text: 'Pagar', url: 'https://kontal.test/{{1}}' },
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
    defaults.bindApproved.mockResolvedValue(undefined);
    connect('META');
    meta.templates.mockResolvedValue([charge]);
    repo.variables.mockResolvedValue({ [charge.id]: mapping });
    repo.buttonLinks.mockResolvedValue({
        [charge.id]: [{ buttonIndex: 1, source: 'PAYMENT_LINK' }],
    });
    repo.bindings.mockResolvedValue([
        { purpose: 'charge', templateId: charge.id, name: charge.name, language: 'pt_BR' },
    ]);
});

it('Meta preenche as variáveis pelo mapeamento e o link no botão, na posição do botão', async () => {
    await sender.sendTemplate(company, '11988887777', 'charge', null, fields);

    expect(meta.send).toHaveBeenCalledWith(
        '555',
        'token',
        '5511988887777',
        charge.name,
        'pt_BR',
        ['Maria', 'a parcela', 'Mensalidade', '15/11/2026', 'R$ 10,00'],
        undefined,
        [{ index: 1, text: 'pagar/token-123' }],
    );
});

it('Evolution monta a mensagem pelo mapeamento e completa a URL do botão', async () => {
    connect('EVOLUTION');
    repo.localTemplate.mockResolvedValue({ ...charge, status: 'READY', headerMedia: null });
    repo.localTemplates.mockResolvedValue([{ ...charge, status: 'READY' }]);

    await sender.sendTemplate(company, '11988887777', 'charge', null, fields);

    expect(evolution.sendTemplate).toHaveBeenCalledWith(
        'instance',
        '5511988887777',
        expect.objectContaining({
            body: 'Maria, a parcela de Mensalidade vence em 15/11/2026. Valor: R$ 10,00',
            buttons: expect.arrayContaining([
                {
                    type: 'URL',
                    text: 'Pagar',
                    url: 'https://kontal.test/pagar/token-123',
                    link: 'PAYMENT_LINK',
                },
            ]),
            previewImageUrl: 'https://kontal.test/og.png',
        }),
    );
});

it('Evolution não leva a imagem de prévia quando o template a desligou', async () => {
    connect('EVOLUTION');
    repo.localTemplate.mockResolvedValue({
        ...charge,
        status: 'READY',
        headerMedia: null,
        linkPreview: false,
    });
    repo.localTemplates.mockResolvedValue([{ ...charge, status: 'READY', linkPreview: false }]);

    await sender.sendTemplate(company, '11988887777', 'charge', null, fields);

    expect(evolution.sendTemplate.mock.calls[0][2].previewImageUrl).toBeUndefined();
});

it('sem o link de pagamento, o envio é bloqueado antes do provedor', async () => {
    await expect(
        sender.sendTemplate(company, '11988887777', 'charge', null, {
            ...fields,
            PAYMENT_LINK: undefined,
        }),
    ).rejects.toMatchObject({ code: 'TEMPLATE_UNFILLED' });
    expect(meta.send).not.toHaveBeenCalled();
});

it('convite sem template vinculado e com a janela fechada não tem como sair', async () => {
    repo.bindings.mockResolvedValue([]);
    connections.lastInboundAt.mockResolvedValue(null);
    await expect(
        sender.send(company, '11988887777', 'invitation', 'Texto', { RECIPIENT_NAME: 'Ana' }),
    ).rejects.toMatchObject({ code: 'WHATSAPP_NOT_CONFIGURED' });
    expect(meta.send).not.toHaveBeenCalled();
});

it('campo sem valor e sem alternativo impede o envio, sem chamar o provedor', async () => {
    await expect(
        sender.sendTemplate(company, '11988887777', 'charge', null, {
            ...fields,
            TITLE_AMOUNT: '',
        }),
    ).rejects.toMatchObject({ code: 'TEMPLATE_UNFILLED' });
    expect(meta.send).not.toHaveBeenCalled();
});

it('conferir se dá para enviar não depende dos dados do envio', async () => {
    const invitation = {
        ...charge,
        id: '900000002',
        name: `${templateNamespace(company)}convite`,
        bodyText: '{{1}} {{2}} {{3}}',
        buttons: [{ type: 'URL' as const, text: 'Aceitar', url: 'https://kontal.test/{{1}}' }],
    };
    meta.templates.mockResolvedValue([invitation]);
    repo.variables.mockResolvedValue({
        [invitation.id]: [
            { source: 'RECIPIENT_NAME' },
            { source: 'COMPANY_NAME' },
            { source: 'RECIPIENT_EMAIL' },
        ],
    });
    repo.buttonLinks.mockResolvedValue({
        [invitation.id]: [{ buttonIndex: 0, source: 'ACTION_LINK' }],
    });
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

    await sender.sendTemplate(company, '11988887777', 'charge', null, fields);

    expect(defaults.bindApproved).toHaveBeenCalledWith(company);
    expect(meta.send).toHaveBeenCalledOnce();
});

it('com template vinculado, não tenta vincular de novo', async () => {
    await sender.sendTemplate(company, '11988887777', 'charge', null, fields);
    expect(defaults.bindApproved).not.toHaveBeenCalled();
});

describe('template escolhido na regra', () => {
    const reminder: MessageTemplate = {
        ...charge,
        id: '900000003',
        name: `${templateNamespace(company)}lembrete`,
        bodyText: 'Olá {{1}}',
        buttons: [{ type: 'URL', text: 'Pagar', url: 'https://kontal.test/{{1}}' }],
    };
    beforeEach(() => {
        meta.templates.mockResolvedValue([charge, reminder]);
        repo.variables.mockResolvedValue({
            [charge.id]: mapping,
            [reminder.id]: [{ source: 'RECIPIENT_NAME' }],
        });
        repo.buttonLinks.mockResolvedValue({
            [charge.id]: [{ buttonIndex: 1, source: 'PAYMENT_LINK' }],
            [reminder.id]: [{ buttonIndex: 0, source: 'PAYMENT_LINK' }],
        });
    });

    it('na Evolution, o botão de site sai com a URL preenchida', async () => {
        connect('EVOLUTION');
        repo.localTemplates.mockResolvedValue([{ ...reminder, status: 'READY' }]);
        repo.localTemplate.mockResolvedValue({ ...reminder, status: 'READY', headerMedia: null });

        await sender.sendTemplate(company, '11988887777', 'reminder_due', reminder.id, fields);

        expect(evolution.sendTemplate).toHaveBeenCalledWith(
            'instance',
            '5511988887777',
            expect.objectContaining({
                body: 'Olá Maria',
                buttons: [expect.objectContaining({ url: 'https://kontal.test/pagar/token-123' })],
            }),
        );
    });

    it('na Meta, o link vai no índice do botão', async () => {
        await sender.sendTemplate(company, '11988887777', 'reminder_due', reminder.id, fields);
        expect(meta.send).toHaveBeenCalledWith(
            '555',
            'token',
            '5511988887777',
            reminder.name,
            'pt_BR',
            ['Maria'],
            undefined,
            [{ index: 0, text: 'pagar/token-123' }],
        );
    });

    it('template escolhido que não atende ao uso falha com o motivo', async () => {
        await expect(
            sender.sendTemplate(company, '11988887777', 'consent', reminder.id, fields),
        ).rejects.toMatchObject({ code: 'TEMPLATE_UNFILLED' });
        expect(meta.send).not.toHaveBeenCalled();
    });

    it('sem template escolhido usa o vinculado ao uso', async () => {
        await sender.sendTemplate(company, '11988887777', 'charge', null, fields);
        expect(meta.send).toHaveBeenCalledWith(
            '555',
            'token',
            '5511988887777',
            charge.name,
            'pt_BR',
            expect.any(Array),
            undefined,
            [{ index: 1, text: 'pagar/token-123' }],
        );
    });

    it('sem template escolhido nem vinculado falha com o motivo', async () => {
        repo.bindings.mockResolvedValue([]);
        await expect(
            sender.sendTemplate(company, '11988887777', 'title_created', null, fields),
        ).rejects.toMatchObject({
            code: 'TEMPLATE_UNFILLED',
            message: 'Nenhum template escolhido para "Título criado ao cliente".',
        });
    });

    it('o consentimento envia os ids das respostas de aceite e recusa', async () => {
        const consent: MessageTemplate = {
            ...charge,
            id: '900000004',
            name: `${templateNamespace(company)}consentimento`,
            bodyText: 'Olá {{1}}',
            buttons: [
                { type: 'QUICK_REPLY', text: 'Aceito' },
                { type: 'QUICK_REPLY', text: 'Não quero' },
            ],
        };
        meta.templates.mockResolvedValue([consent]);
        repo.variables.mockResolvedValue({ [consent.id]: [{ source: 'RECIPIENT_NAME' }] });
        repo.buttonLinks.mockResolvedValue({});
        repo.bindings.mockResolvedValue([
            { purpose: 'consent', templateId: consent.id, name: consent.name, language: 'pt_BR' },
        ]);
        await sender.sendTemplate(company, '11988887777', 'consent', null, fields);
        expect(meta.send.mock.calls[0][6]).toHaveLength(2);
    });
});
