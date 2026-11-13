import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { WhatsAppService } from '@/application/whatsapp/whatsapp.service.js';
import type { IWhatsAppMessageRepository } from '@/domain/whatsapp/whatsapp-message.js';
import type { IWhatsAppRepository } from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppWebhooksController } from './whatsapp-webhooks.controller.js';

const row = { id: 'conn', companyId: 'company', provider: 'EVOLUTION', instanceName: 'kontal-1' };
const repo = { findById: vi.fn() };
const messages = { record: vi.fn() };
const whatsapp = { evolutionSecret: () => 'secret', refresh: vi.fn() };
const controller = new WhatsAppWebhooksController(
    whatsapp as unknown as WhatsAppService,
    repo as unknown as IWhatsAppRepository,
    messages as unknown as IWhatsAppMessageRepository,
    {} as ConfigService<Env, true>,
);
const receive = (data: unknown, event = 'MESSAGES_UPSERT') =>
    controller.evolution('conn', 'secret', { event, instance: 'kontal-1', data });
const incoming = (overrides: Record<string, unknown> = {}) => ({
    key: { id: 'wamid-1', remoteJid: '5511900000000@s.whatsapp.net', fromMe: false },
    message: { conversation: 'Oi' },
    messageTimestamp: 1_800_000_000,
    ...overrides,
});

beforeEach(() => {
    vi.resetAllMocks();
    repo.findById.mockResolvedValue(row);
});

describe('webhook da Evolution', () => {
    it('grava a mensagem de texto recebida', async () => {
        await receive(incoming());
        expect(messages.record).toHaveBeenCalledWith({
            companyId: 'company',
            connectionId: 'conn',
            contactPhone: '5511900000000',
            direction: 'INBOUND',
            kind: 'TEXT',
            body: 'Oi',
            providerMessageId: 'wamid-1',
            sentAt: new Date(1_800_000_000_000),
        });
    });
    it('lê o texto de uma resposta com citação e aceita lotes', async () => {
        await receive([incoming({ message: { extendedTextMessage: { text: 'Café' } } })]);
        expect(messages.record).toHaveBeenCalledWith(expect.objectContaining({ body: 'Café' }));
    });
    it('registra mídia e botões como mensagem sem texto', async () => {
        await receive(incoming({ message: { imageMessage: {} } }));
        expect(messages.record).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'OTHER', body: '[mensagem]' }),
        );
    });
    it('ignora mensagens enviadas pelo próprio número, grupos e dados inválidos', async () => {
        await receive(
            incoming({ key: { id: 'a', remoteJid: '5511900000000@s.whatsapp.net', fromMe: true } }),
        );
        await receive(incoming({ key: { id: 'b', remoteJid: '1203630@g.us' } }));
        await receive({ qualquer: 'coisa' });
        expect(messages.record).not.toHaveBeenCalled();
    });
    it('recusa chamadas sem o segredo da conexão', async () => {
        await expect(
            controller.evolution('conn', 'errado', {
                event: 'MESSAGES_UPSERT',
                instance: 'kontal-1',
                data: incoming(),
            }),
        ).rejects.toThrow();
        expect(messages.record).not.toHaveBeenCalled();
    });
});
