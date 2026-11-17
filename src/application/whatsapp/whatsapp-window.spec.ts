import type { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import {
    isCustomerServiceWindowOpen,
    type IWhatsAppRepository,
    type IEvolutionClient,
    type IMetaClient,
    type IWhatsAppRouter,
    type WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import { WhatsAppSenderService } from './whatsapp-sender.service.js';
import { WhatsAppService } from './whatsapp.service.js';
const repo = {
        find: vi.fn(),
        lastInboundAt: vi.fn(),
        claim: vi.fn(),
        consumeAuthorization: vi.fn(),
        release: vi.fn(),
        update: vi.fn(),
    },
    meta = { sendText: vi.fn(), send: vi.fn(), identify: vi.fn(), activate: vi.fn() },
    evolution = { send: vi.fn(), sendTemplate: vi.fn() };
const templateFor = vi.fn();
const prepare = vi.fn();
const values: Record<string, unknown> = {};
/** Template vinculado à notificação; null simula a conexão sem template escolhido. */
let bound: { name: string; language: string; buttons: [] } | null;
const service = new WhatsAppSenderService(
    repo as unknown as IWhatsAppRepository,
    evolution as unknown as IEvolutionClient,
    meta as unknown as IMetaClient,
    { decrypt: () => 'token' } as unknown as ICredentialCipher,
    { templateFor, prepare } as unknown as WhatsAppTemplateDeliveryService,
    { bindApproved: async () => undefined } as never,
);
const connections = new WhatsAppService(
    repo as unknown as IWhatsAppRepository,
    evolution as unknown as IEvolutionClient,
    meta as unknown as IMetaClient,
    {} as IWhatsAppRouter,
    { decrypt: () => 'token' } as unknown as ICredentialCipher,
    { get: (key: string) => values[key] } as ConfigService<Env, true>,
    { provision: vi.fn().mockResolvedValue(undefined) } as never,
);
let row: WhatsAppConnection;
beforeEach(() => {
    vi.resetAllMocks();
    bound = { name: 'notification', language: 'pt_BR', buttons: [] };
    templateFor.mockImplementation(async () => bound);
    prepare.mockImplementation((_provider: string, template: { name: string }) => ({
        kind: 'META',
        name: template.name,
        language: 'pt_BR',
        parameters: ['Título', 'Detalhes', 'https://app.test'],
        urlButtons: [],
    }));
    row = {
        id: 'conn',
        companyId: 'company',
        provider: 'META',
        status: 'CONNECTED',
        canSend: true,
        phoneNumberId: '123456',
        tokenCiphertext: 'encrypted',
    } as WhatsAppConnection;
    repo.find.mockResolvedValue(row);
    repo.lastInboundAt.mockResolvedValue(null);
    meta.sendText.mockResolvedValue(true);
});
it.each([
    null,
    new Date('invalid'),
    new Date('2026-11-09T00:00:01Z'),
    new Date('2026-11-08T00:00:00Z'),
])('janela desconhecida, inválida, futura ou com 24h exatas é fechada', last => {
    expect(isCustomerServiceWindowOpen(last, new Date('2026-11-09T00:00:00Z'))).toBe(false);
});
it('janela abre somente antes do limite de 24h', () => {
    expect(
        isCustomerServiceWindowOpen(
            new Date('2026-11-08T00:00:00.001Z'),
            new Date('2026-11-09T00:00:00Z'),
        ),
    ).toBe(true);
});
const send = () =>
    service.send('company', '11999999999', 'notification', 'Texto', {
        REQUEST_TITLE: 'Título',
        REQUEST_DETAIL: 'Detalhes',
        ACTION_LINK: 'https://app.test',
    });
it('usa texto livre dentro da janela e consulta empresa, conexão e destinatário', async () => {
    repo.lastInboundAt.mockResolvedValue(new Date(Date.now() - 60_000));
    await send();
    expect(repo.lastInboundAt).toHaveBeenCalledWith('company', 'conn', '5511999999999');
    expect(meta.sendText).toHaveBeenCalledWith('123456', 'token', '5511999999999', 'Texto');
    expect(meta.send).not.toHaveBeenCalled();
});
it.each([null, new Date(Date.now() - 86400_000 - 1000)])(
    'usa template sem janela confirmada',
    async last => {
        repo.lastInboundAt.mockResolvedValue(last);
        await send();
        expect(meta.sendText).not.toHaveBeenCalled();
        expect(meta.send).toHaveBeenCalledWith(
            '123456',
            'token',
            '5511999999999',
            'notification',
            'pt_BR',
            expect.any(Array),
            undefined,
            [],
        );
    },
);
it('permite texto livre sem template configurado quando a janela está aberta', async () => {
    bound = null;
    repo.lastInboundAt.mockResolvedValue(new Date());
    await send();
    expect(meta.sendText).toHaveBeenCalledOnce();
});
it('sem template e com janela fechada bloqueia antes de chamar o provedor', async () => {
    bound = null;
    await expect(send()).rejects.toMatchObject({ code: 'WHATSAPP_NOT_CONFIGURED' });
    expect(meta.send).not.toHaveBeenCalled();
    expect(meta.sendText).not.toHaveBeenCalled();
});
it('usa template se a Meta recusar texto porque a janela encerrou', async () => {
    repo.lastInboundAt.mockResolvedValue(new Date());
    meta.sendText.mockResolvedValue(false);
    await send();
    expect(meta.send).toHaveBeenCalledOnce();
});
it('não dispara segunda mensagem em falha de rede de resultado incerto', async () => {
    repo.lastInboundAt.mockResolvedValue(new Date());
    meta.sendText.mockRejectedValue(new Error('timeout'));
    await expect(send()).rejects.toThrow('timeout');
    expect(meta.send).not.toHaveBeenCalled();
});
it('mantém o transporte Evolution sem consulta à janela Meta', async () => {
    bound = null;
    row.provider = 'EVOLUTION';
    row.instanceName = 'kontal-instance';
    await send();
    expect(repo.lastInboundAt).not.toHaveBeenCalled();
    expect(evolution.send).toHaveBeenCalledOnce();
});

it('exige desconexão para trocar o número Meta e não herda a janela de outro remetente', async () => {
    meta.identify.mockResolvedValue({ phoneId: '999999' });
    await expect(
        connections.connectMeta('company', 'actor', {
            connectionId: 'conn',
            state: 'state',
            code: 'code',
            phoneNumberId: '999999',
            wabaId: '777777',
        }),
    ).rejects.toMatchObject({ code: 'WHATSAPP_UNAVAILABLE' });
    expect(meta.activate).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalledWith(
        'company',
        'conn',
        expect.objectContaining({ phoneNumberId: '999999' }),
    );
});

it('envia o template Evolution selecionado sem consultar janela ou fallback Meta', async () => {
    row.provider = 'EVOLUTION';
    row.instanceName = 'kontal-instance';
    const rendered = {
        templateId: 'local-id',
        body: 'Olá',
        header: null,
        footer: null,
        buttons: [{ type: 'URL', text: 'Abrir', url: 'https://app.test' }],
    };
    prepare.mockReturnValue({ kind: 'EVOLUTION', message: rendered });
    await send();
    expect(evolution.sendTemplate).toHaveBeenCalledWith(
        'kontal-instance',
        '5511999999999',
        rendered,
    );
    expect(evolution.send).not.toHaveBeenCalled();
    expect(repo.lastInboundAt).not.toHaveBeenCalled();
    expect(meta.send).not.toHaveBeenCalled();
});
it('não repete em texto quando o envio interativo tem resultado incerto', async () => {
    row.provider = 'EVOLUTION';
    row.instanceName = 'kontal-instance';
    prepare.mockReturnValue({ kind: 'EVOLUTION', message: { body: 'Olá' } });
    evolution.sendTemplate.mockRejectedValue(new Error('timeout'));
    await expect(send()).rejects.toThrow('timeout');
    expect(evolution.send).not.toHaveBeenCalled();
});
