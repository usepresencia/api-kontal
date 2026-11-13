import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { AutoReplyKind } from '@/domain/whatsapp/default-templates.js';
import type {
    AutoReply,
    IWhatsAppAutoReplyRepository,
} from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import { WhatsAppAutoRepliesService } from './whatsapp-auto-replies.service.js';

function setup(initial: Partial<Record<AutoReplyKind, AutoReply>> = {}) {
    const store = new Map(Object.entries(initial)) as Map<AutoReplyKind, AutoReply>;
    const repository: IWhatsAppAutoReplyRepository = {
        find: vi.fn(async (_c, kind) => store.get(kind) ?? null),
        seedMissing: vi.fn(async (_c, replies) => {
            for (const kind of Object.keys(replies) as AutoReplyKind[])
                if (!store.has(kind)) store.set(kind, replies[kind]);
        }),
        save: vi.fn(async (_c, kind, reply) => {
            store.set(kind, reply);
        }),
    };
    return { service: new WhatsAppAutoRepliesService(repository), repository, store };
}

describe('WhatsAppAutoRepliesService', () => {
    it('lista as duas respostas, criando o padrão quando a empresa ainda não tem', async () => {
        const { service } = setup();
        const list = await service.list('c1');
        expect(list.map(item => item.kind)).toEqual(['ACCEPTED', 'REFUSED']);
        expect(list[0].button).toBe('Parar lembretes');
    });

    it('mantém o texto que a empresa já editou', async () => {
        const { service } = setup({ ACCEPTED: { text: 'Valeu, {{nome}}!', button: 'Parar' } });
        const list = await service.list('c1');
        expect(list[0]).toEqual({ kind: 'ACCEPTED', text: 'Valeu, {{nome}}!', button: 'Parar' });
    });

    it('grava a edição', async () => {
        const { service, repository } = setup();
        await service.save('c1', 'REFUSED', { text: 'Sem problemas, {{nome}}.', button: 'Voltar' });
        expect(repository.save).toHaveBeenCalledWith('c1', 'REFUSED', {
            text: 'Sem problemas, {{nome}}.',
            button: 'Voltar',
        });
    });

    it.each([
        ['texto vazio', { text: '  ', button: 'Ok' }],
        ['botão vazio', { text: 'Oi', button: '' }],
        ['botão com mais de 20 caracteres', { text: 'Oi', button: 'x'.repeat(21) }],
        ['variável desconhecida', { text: 'Oi {{cpf}}', button: 'Ok' }],
        ['texto grande demais', { text: 'x'.repeat(1025), button: 'Ok' }],
    ])('recusa: %s', async (_name, reply) => {
        const { service, repository } = setup();
        await expect(service.save('c1', 'ACCEPTED', reply)).rejects.toMatchObject({
            code: ErrorCode.VALIDATION_ERROR,
        });
        expect(repository.save).not.toHaveBeenCalled();
    });
});
