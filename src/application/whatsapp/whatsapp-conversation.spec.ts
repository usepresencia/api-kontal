import { WhatsAppConversationService } from './whatsapp-conversation.service.js';
import type { WhatsAppTemplateDeliveryService } from './whatsapp-template-delivery.service.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import type { IWhatsAppMessageRepository } from '@/domain/whatsapp/whatsapp-message.js';
import type {
    IEvolutionClient,
    IMetaClient,
    IWhatsAppRepository,
    WhatsAppConnection,
} from '@/domain/whatsapp/whatsapp.ports.js';

const company = 'company';
const repo = { find: vi.fn(), lastInboundAt: vi.fn() };
const messages = { record: vi.fn(), conversation: vi.fn() };
const evolution = { send: vi.fn(), sendTemplate: vi.fn() };
const meta = { sendText: vi.fn(), send: vi.fn() };
const templates = { resolveForSend: vi.fn() };
const service = new WhatsAppConversationService(
    repo as unknown as IWhatsAppRepository,
    messages as unknown as IWhatsAppMessageRepository,
    evolution as unknown as IEvolutionClient,
    meta as unknown as IMetaClient,
    { decrypt: () => 'token' } as unknown as ICredentialCipher,
    templates as unknown as WhatsAppTemplateDeliveryService,
);
const connection = (patch: Partial<WhatsAppConnection> = {}) =>
    ({
        id: 'conn',
        companyId: company,
        provider: 'META',
        status: 'CONNECTED',
        canSend: true,
        phoneNumberId: 'phone-id',
        instanceName: 'kontal-instance',
        tokenCiphertext: 'encrypted',
        ...patch,
    }) as WhatsAppConnection;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

beforeEach(() => {
    vi.resetAllMocks();
    repo.find.mockResolvedValue(connection());
    messages.conversation.mockResolvedValue([]);
});

describe('conversation', () => {
    it('informa a janela aberta da API oficial e o horário em que ela fecha', async () => {
        repo.lastInboundAt.mockResolvedValue(hoursAgo(2));
        const view = await service.conversation(company, 'conn', '(11) 90000-0000');
        expect(view).toMatchObject({ phone: '5511900000000', canSendText: true });
        expect(view.window.open).toBe(true);
        expect(view.window.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    });
    it('informa a janela fechada quando a última mensagem recebida passou de 24 horas', async () => {
        repo.lastInboundAt.mockResolvedValue(hoursAgo(25));
        expect(await service.conversation(company, 'conn', '11900000000')).toMatchObject({
            canSendText: false,
            window: { open: false },
        });
    });
    it('na Evolution o texto livre está sempre disponível', async () => {
        repo.find.mockResolvedValue(connection({ provider: 'EVOLUTION' }));
        expect(await service.conversation(company, 'conn', '11900000000')).toMatchObject({
            canSendText: true,
        });
        expect(repo.lastInboundAt).not.toHaveBeenCalled();
    });
    it('recusa conexão de outra empresa e telefone inválido', async () => {
        await expect(service.conversation(company, 'other', '11900000000')).rejects.toMatchObject({
            code: 'NOT_FOUND',
        });
        await expect(service.conversation(company, 'conn', '123')).rejects.toMatchObject({
            code: 'VALIDATION_ERROR',
        });
    });
});

describe('sendText', () => {
    it('envia pela Meta com a janela aberta e registra a mensagem', async () => {
        repo.lastInboundAt.mockResolvedValue(hoursAgo(1));
        meta.sendText.mockResolvedValue(true);
        await service.sendText(company, 'conn', '11900000000', 'Olá');
        expect(meta.sendText).toHaveBeenCalledWith('phone-id', 'token', '5511900000000', 'Olá');
        expect(messages.record).toHaveBeenCalledWith(
            expect.objectContaining({ direction: 'OUTBOUND', kind: 'TEXT', body: 'Olá' }),
        );
    });
    it('não envia pela Meta com a janela fechada', async () => {
        repo.lastInboundAt.mockResolvedValue(null);
        await expect(service.sendText(company, 'conn', '11900000000', 'Olá')).rejects.toMatchObject(
            { code: 'WHATSAPP_UNAVAILABLE' },
        );
        expect(meta.sendText).not.toHaveBeenCalled();
        expect(messages.record).not.toHaveBeenCalled();
    });
    it('não registra a mensagem quando a Meta recusa o envio', async () => {
        repo.lastInboundAt.mockResolvedValue(hoursAgo(1));
        meta.sendText.mockResolvedValue(false);
        await expect(service.sendText(company, 'conn', '11900000000', 'Olá')).rejects.toMatchObject(
            { code: 'WHATSAPP_UNAVAILABLE' },
        );
        expect(messages.record).not.toHaveBeenCalled();
    });
    it('envia texto livre pela Evolution sem consultar a janela', async () => {
        repo.find.mockResolvedValue(connection({ provider: 'EVOLUTION' }));
        await service.sendText(company, 'conn', '11900000000', 'Olá');
        expect(evolution.send).toHaveBeenCalledWith('kontal-instance', '5511900000000', 'Olá');
        expect(repo.lastInboundAt).toHaveBeenCalledTimes(0);
    });
    it('recusa conexão sem permissão de envio', async () => {
        repo.find.mockResolvedValue(connection({ canSend: false }));
        await expect(service.sendText(company, 'conn', '11900000000', 'Olá')).rejects.toMatchObject(
            { code: 'WHATSAPP_UNAVAILABLE' },
        );
    });
});

describe('sendTemplate', () => {
    it('envia o template aprovado pela Meta e registra o texto preenchido', async () => {
        templates.resolveForSend.mockResolvedValue({
            kind: 'META',
            name: 'kontal_x_aviso',
            language: 'pt_BR',
            preview: 'Olá Ana',
        });
        await service.sendTemplate(company, 'conn', '11900000000', 'tpl', ['Ana']);
        expect(meta.send).toHaveBeenCalledWith(
            'phone-id',
            'token',
            '5511900000000',
            'kontal_x_aviso',
            'pt_BR',
            ['Ana'],
        );
        expect(messages.record).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'TEMPLATE', body: 'Olá Ana' }),
        );
    });
    it('envia o template local pela Evolution', async () => {
        repo.find.mockResolvedValue(connection({ provider: 'EVOLUTION' }));
        const message = { templateId: 'tpl', body: 'Olá Ana' };
        templates.resolveForSend.mockResolvedValue({
            kind: 'EVOLUTION',
            message,
            preview: 'Olá Ana',
        });
        await service.sendTemplate(company, 'conn', '11900000000', 'tpl', ['Ana']);
        expect(evolution.sendTemplate).toHaveBeenCalledWith(
            'kontal-instance',
            '5511900000000',
            message,
        );
    });
});
