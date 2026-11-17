import { describe, expect, it, vi } from 'vitest';
import type { IPartyConsentRepository } from '@/domain/consent/party-consent.repository.interface.js';
import { DEFAULT_AUTO_REPLIES } from '@/domain/whatsapp/default-templates.js';
import type { WhatsAppConnection } from '@/domain/whatsapp/whatsapp.ports.js';
import { ConsentReplyService } from './consent-reply.service.js';
import { PartyConsentService } from './party-consent.service.js';

const connection = { id: 'conn', companyId: 'c1' } as WhatsAppConnection;

function setup(
    options: {
        found?: boolean;
        replyError?: boolean;
        duplicate?: boolean;
        members?: { userId: string; name: string; companyName: string }[];
    } = {},
) {
    const repository: IPartyConsentRepository = {
        get: vi.fn(),
        set: vi.fn(async () => undefined),
        party: vi.fn(),
        requestContext: vi.fn(),
        requestsSince: vi.fn(),
        recordRequest: vi.fn(),
        enqueueRequest: vi.fn(),
        partiesByPhone: vi.fn(async (_company, phone) =>
            options.found === false || phone !== '5511988887777'
                ? []
                : [
                      { id: 'p1', name: 'Maria Souza', companyName: 'Kontal Demo' },
                      ...(options.duplicate
                          ? [{ id: 'p2', name: 'Maria S. Filial', companyName: 'Kontal Demo' }]
                          : []),
                  ],
        ),
    };
    const sender = {
        replyWithButton: vi.fn(async () => {
            if (options.replyError) throw new Error('janela fechada');
        }),
    };
    const replies = { find: vi.fn(async () => null) };
    const consent = new PartyConsentService(repository, { get: () => undefined } as never);
    const members = {
        membersByPhone: vi.fn(async () => options.members ?? []),
        setStatus: vi.fn(async () => undefined),
    };
    const service = new ConsentReplyService(
        repository,
        consent,
        sender as never,
        replies as never,
        members as never,
    );
    return { service, repository, sender, replies, members };
}

describe('ConsentReplyService.handle', () => {
    it('aceitar grava aceito pelo botão e responde com o botão Parar lembretes', async () => {
        const { service, repository, sender } = setup();
        await service.handle(connection, '5511988887777', 'consent:accept');
        expect(repository.set).toHaveBeenCalledWith({
            partyId: 'p1',
            channel: 'WHATSAPP',
            status: 'ACCEPTED',
            source: 'BUTTON',
        });
        expect(sender.replyWithButton).toHaveBeenCalledWith(
            'c1',
            '5511988887777',
            'Combinado, Maria Souza! Você receberá os avisos da Kontal Demo por aqui.',
            { id: 'consent:revoke', title: 'Parar lembretes' },
        );
    });

    it('recusar e parar gravam recusado e respondem com o botão Receber lembretes', async () => {
        for (const id of ['consent:refuse', 'consent:revoke']) {
            const { service, repository, sender } = setup();
            await service.handle(connection, '5511988887777', id);
            expect(repository.set).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'REFUSED', source: 'BUTTON' }),
            );
            expect(sender.replyWithButton).toHaveBeenCalledWith(
                'c1',
                '5511988887777',
                expect.stringContaining('Não enviaremos avisos por aqui'),
                { id: 'consent:resume', title: 'Receber lembretes' },
            );
        }
    });

    it('receber lembretes de novo volta a aceito', async () => {
        const { service, repository } = setup();
        await service.handle(connection, '5511988887777', 'consent:resume');
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'ACCEPTED' }),
        );
    });

    it('texto livre ou id desconhecido não altera nada e não responde', async () => {
        const { service, repository, sender } = setup();
        await service.handle(connection, '5511988887777', undefined);
        await service.handle(connection, '5511988887777', 'PARAR');
        expect(repository.set).not.toHaveBeenCalled();
        expect(sender.replyWithButton).not.toHaveBeenCalled();
    });

    it('telefone que não é de nenhuma contraparte da empresa não altera nada', async () => {
        const { service, repository, sender } = setup({ found: false });
        await service.handle(connection, '5511999990000', 'consent:accept');
        expect(repository.set).not.toHaveBeenCalled();
        expect(sender.replyWithButton).not.toHaveBeenCalled();
    });

    it('usa o texto editado pela empresa', async () => {
        const { service, sender, replies } = setup();
        replies.find.mockResolvedValue({ text: 'Valeu, {{nome}}!', button: 'Parar' } as never);
        await service.handle(connection, '5511988887777', 'consent:accept');
        expect(sender.replyWithButton).toHaveBeenCalledWith(
            'c1',
            '5511988887777',
            'Valeu, Maria Souza!',
            { id: 'consent:revoke', title: 'Parar' },
        );
        expect(DEFAULT_AUTO_REPLIES.ACCEPTED.button).toBe('Parar lembretes');
    });

    it('falha ao responder não desfaz o novo estado', async () => {
        const { service, repository } = setup({ replyError: true });
        await expect(
            service.handle(connection, '5511988887777', 'consent:accept'),
        ).resolves.toBeUndefined();
        expect(repository.set).toHaveBeenCalledTimes(1);
    });
});

describe('contrapartes com o mesmo telefone', () => {
    it('o clique vale para todas e a resposta sai uma vez só', async () => {
        const { service, repository, sender } = setup({ duplicate: true });
        await service.handle(connection, '5511988887777', 'consent:accept');
        expect(repository.set).toHaveBeenCalledTimes(2);
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ partyId: 'p1', status: 'ACCEPTED' }),
        );
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ partyId: 'p2', status: 'ACCEPTED' }),
        );
        expect(sender.replyWithButton).toHaveBeenCalledTimes(1);
    });
});

describe('membros da empresa', () => {
    const ana = { userId: 'u1', name: 'Ana Lima', companyName: 'Kontal Demo' };

    it('telefone de um cliente e de um membro: o clique atualiza os dois', async () => {
        const { service, repository, members, sender } = setup({ members: [ana] });
        await service.handle(connection, '5511988887777', 'consent:accept');
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ partyId: 'p1', status: 'ACCEPTED' }),
        );
        expect(members.setStatus).toHaveBeenCalledWith('c1', 'u1', 'ACCEPTED', 'BUTTON');
        expect(sender.replyWithButton).toHaveBeenCalledTimes(1);
    });

    it('telefone só de membro: atualiza e responde com o nome do membro', async () => {
        const { service, repository, members, sender } = setup({ found: false, members: [ana] });
        await service.handle(connection, '5511988887777', 'consent:refuse');
        expect(repository.set).not.toHaveBeenCalled();
        expect(members.setStatus).toHaveBeenCalledWith('c1', 'u1', 'REFUSED', 'BUTTON');
        expect(sender.replyWithButton).toHaveBeenCalledWith(
            'c1',
            '5511988887777',
            expect.stringContaining('Ana Lima'),
            expect.anything(),
        );
    });
});
