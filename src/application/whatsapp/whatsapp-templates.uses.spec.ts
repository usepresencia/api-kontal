import type {
    IWhatsAppTemplateRepository,
    MessageTemplate,
} from '@/domain/whatsapp/whatsapp-template.js';
import type { IMetaClient, IWhatsAppRepository } from '@/domain/whatsapp/whatsapp.ports.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import { ReminderTemplateCatalogService } from './reminder-template-catalog.service.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';
import { WhatsAppTemplatesService } from './whatsapp-templates.service.js';

const company = '11111111-1111-4111-8111-111111111111';
const connections = { find: vi.fn() };
const repo = {
    variables: vi.fn(),
    buttonLinks: vi.fn(),
    saveButtonLinks: vi.fn(),
    saveVariables: vi.fn(),
    removeVariables: vi.fn(),
    localTemplates: vi.fn(),
    saveLocal: vi.fn(),
    bindings: vi.fn(),
    bind: vi.fn(),
    unbind: vi.fn(),
    removeBindings: vi.fn(),
    media: vi.fn(),
};
const catalog = new WhatsAppTemplateCatalogService(
    connections as unknown as IWhatsAppRepository,
    {} as IMetaClient,
    repo as unknown as IWhatsAppTemplateRepository,
    {} as ICredentialCipher,
);
const service = new WhatsAppTemplatesService(
    {} as IMetaClient,
    repo as unknown as IWhatsAppTemplateRepository,
    catalog,
    { get: () => 'https://kontal.test' } as never,
);
const reminders = new ReminderTemplateCatalogService(catalog);

const local = (patch: Partial<MessageTemplate>): MessageTemplate => ({
    id: 'tpl-1',
    name: 'kontal_titulo_criado',
    language: 'pt_BR',
    category: 'UTILITY',
    status: 'READY',
    bodyText: 'Olá, {{1}}! Registramos {{2}}.',
    headerFormat: null,
    headerText: null,
    footerText: null,
    buttons: [],
    ...patch,
});
let templates: MessageTemplate[];

beforeEach(() => {
    vi.resetAllMocks();
    connections.find.mockResolvedValue({
        id: 'conn',
        companyId: company,
        provider: 'EVOLUTION',
        status: 'CONNECTED',
    });
    templates = [
        local({
            buttons: [{ type: 'URL', text: 'Pagar', url: 'https://kontal.test/{{1}}' }],
        }),
    ];
    repo.localTemplates.mockImplementation(async () => templates);
    repo.variables.mockResolvedValue({
        'tpl-1': [{ source: 'RECIPIENT_NAME' }, { source: 'COMPANY_NAME' }],
    });
    repo.buttonLinks.mockResolvedValue({ 'tpl-1': [{ buttonIndex: 0, source: 'PAYMENT_LINK' }] });
    repo.bindings.mockResolvedValue([]);
});

it('lista o título criado com botão de pagamento no aviso "título criado", com o aviso do link', async () => {
    expect(await reminders.compatibleTemplatesFor(company, 'title_created')).toEqual([
        {
            id: 'tpl-1',
            name: 'kontal_titulo_criado',
            bodyText: 'Olá, {{1}}! Registramos {{2}}.',
            warnings: ['Usa o link de pagamento no botão: em títulos sem cobrança o envio falha.'],
        },
    ]);
});

it('regra de lembrete aceita template que usa o nome da empresa', async () => {
    expect(await reminders.compatibleIds(company, 'BEFORE')).toEqual(['tpl-1']);
});

it('vincular ao consentimento um template sem as respostas rápidas é recusado com a exigência', async () => {
    await expect(service.bind(company, 'consent', 'tpl-1')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: expect.stringMatching(/dois botões de resposta rápida/),
    });
    expect(repo.bind).not.toHaveBeenCalled();
});

it('a listagem traz os usos de cada template', async () => {
    const page = await service.list(company, { page: 1, pageSize: 10 });
    expect(page.items[0].uses).toEqual([
        'notification',
        'reminder_due',
        'reminder_overdue',
        'title_created',
        'title_settled',
        'charge',
        'member_reminder_due',
        'member_reminder_overdue',
        'member_title_created',
        'member_title_settled',
        'member_movement_pending',
    ]);
});

it('editar na Evolution e tirar o link do convite remove o vínculo do convite', async () => {
    templates = [
        local({
            id: 'tpl-1',
            name: 'kontal_convite_usuario',
            buttons: [{ type: 'URL', text: 'Aceitar', url: 'https://kontal.test/{{1}}' }],
        }),
    ];
    repo.buttonLinks.mockResolvedValue({ 'tpl-1': [{ buttonIndex: 0, source: 'ACTION_LINK' }] });
    repo.bindings.mockResolvedValue([
        {
            purpose: 'invitation',
            templateId: 'tpl-1',
            name: 'kontal_convite_usuario',
            language: 'pt_BR',
        },
        {
            purpose: 'title_created',
            templateId: 'tpl-1',
            name: 'kontal_convite_usuario',
            language: 'pt_BR',
        },
    ]);
    repo.saveLocal.mockImplementation(async () => {
        templates = [local({ id: 'tpl-1', name: 'kontal_convite_usuario', buttons: [] })];
        repo.buttonLinks.mockResolvedValue({});
        return { id: 'tpl-1', status: 'READY' };
    });
    await service.save(
        company,
        {
            name: 'kontal_convite_usuario',
            language: 'pt_BR',
            category: 'UTILITY',
            bodyText: 'Olá, {{1}}! Registramos {{2}}.',
            bodyExamples: [],
            buttons: [],
            variables: [{ source: 'RECIPIENT_NAME' }, { source: 'COMPANY_NAME' }],
        },
        'tpl-1',
    );
    expect(repo.unbind).toHaveBeenCalledWith('conn', 'invitation');
    expect(repo.unbind).not.toHaveBeenCalledWith('conn', 'title_created');
});
