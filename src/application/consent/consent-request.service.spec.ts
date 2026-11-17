import { describe, expect, it, vi } from 'vitest';
import type {
    IPartyConsentRepository,
    PartyRequestContext,
} from '@/domain/consent/party-consent.repository.interface.js';
import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { TemplateFillError } from '@/domain/whatsapp/whatsapp-template.js';
import { ConsentRequestService } from './consent-request.service.js';
import { PartyConsentService } from './party-consent.service.js';

const context = (partial: Partial<PartyRequestContext> = {}): PartyRequestContext => ({
    partyName: 'Acme Comércio',
    phone: '(11) 98888-7777',
    kind: 'CLIENT',
    ownerFirstName: 'Carlos',
    companyName: 'Kontal Demo',
    ...partial,
});

function setup(
    options: {
        context?: PartyRequestContext | null;
        status?: ConsentStatus | null;
        recentRequests?: number;
        sendError?: Error;
    } = {},
) {
    let status: ConsentStatus | null = options.status ?? null;
    const repository: IPartyConsentRepository = {
        get: vi.fn(async () =>
            status
                ? {
                      channel: 'WHATSAPP' as const,
                      status,
                      source: 'SYSTEM' as const,
                      changedAt: new Date(),
                      actorUserId: null,
                  }
                : null,
        ),
        set: vi.fn(async change => {
            status = change.status;
        }),
        party: vi.fn(),
        requestContext: vi.fn(async () =>
            options.context === undefined ? context() : options.context,
        ),
        partiesByPhone: vi.fn(),
        requestsSince: vi.fn(async () => options.recentRequests ?? 0),
        recordRequest: vi.fn(async () => undefined),
        enqueueRequest: vi.fn(async () => undefined),
    };
    const sender = {
        sendTemplate: vi.fn(async () => {
            if (options.sendError) throw options.sendError;
        }),
    };
    const consent = new PartyConsentService(repository, {
        get: () => undefined,
    } as never);
    const service = new ConsentRequestService(repository, consent, sender as never);
    return { service, repository, sender, status: () => status };
}

describe('ConsentRequestService.request', () => {
    it('cadastrar cliente com telefone cria a entrega do pedido, sem enviar na hora', async () => {
        const { service, sender, repository, status } = setup();
        expect(await service.request('c1', 'p1')).toBe('QUEUED');
        expect(repository.enqueueRequest).toHaveBeenCalledWith('c1', 'p1');
        expect(repository.recordRequest).toHaveBeenCalledWith('p1');
        expect(sender.sendTemplate).not.toHaveBeenCalled();
        expect(status()).toBeNull();
    });

    it.each([
        ['fornecedor', { context: context({ kind: 'SUPPLIER' }) }],
        ['sem telefone', { context: context({ phone: '' }) }],
        ['telefone inválido', { context: context({ phone: '123' }) }],
        ['já aceitou', { status: 'ACCEPTED' as const }],
    ])('não cria entrega: %s', async (_name, options) => {
        const { service, repository } = setup(options);
        expect(await service.request('c1', 'p1')).toBe('SKIPPED');
        expect(repository.enqueueRequest).not.toHaveBeenCalled();
    });

    it('recusa o quarto pedido em 24 horas', async () => {
        const { service, repository } = setup({ recentRequests: 3 });
        await expect(service.request('c1', 'p1')).rejects.toMatchObject({
            code: ErrorCode.CONFLICT,
        });
        expect(repository.enqueueRequest).not.toHaveBeenCalled();
    });

    it('contraparte inexistente não é encontrada', async () => {
        const { service } = setup({ context: null });
        await expect(service.request('c1', 'p1')).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
    });
});

describe('ConsentRequestService.deliver', () => {
    it('envia o template de consentimento com nome, dono, empresa e telefone e marca aguardando', async () => {
        const { service, sender, status } = setup();
        expect(await service.deliver('c1', 'p1')).toBe('SENT');
        expect(sender.sendTemplate).toHaveBeenCalledWith('c1', '(11) 98888-7777', 'consent', null, {
            RECIPIENT_NAME: 'Acme Comércio',
            RECIPIENT_PHONE: '(11) 98888-7777',
            OWNER_FIRST_NAME: 'Carlos',
            COMPANY_NAME: 'Kontal Demo',
        });
        expect(status()).toBe('PENDING');
    });

    it('sem conexão, não envia e não marca aguardando', async () => {
        const { service, status } = setup({
            sendError: new DomainError(ErrorCode.WHATSAPP_UNAVAILABLE, 'sem conexão'),
        });
        expect(await service.deliver('c1', 'p1')).toBe('SKIPPED');
        expect(status()).toBeNull();
    });

    it('template de consentimento sem os botões falha com o motivo', async () => {
        const { service, status } = setup({
            sendError: new TemplateFillError('O pedido de consentimento precisa de dois botões.'),
        });
        await expect(service.deliver('c1', 'p1')).rejects.toBeInstanceOf(TemplateFillError);
        expect(status()).toBeNull();
    });

    it('quem aceitou enquanto o pedido esperava não recebe de novo', async () => {
        const { service, sender } = setup({ status: 'ACCEPTED' });
        expect(await service.deliver('c1', 'p1')).toBe('SKIPPED');
        expect(sender.sendTemplate).not.toHaveBeenCalled();
    });
});

describe('ConsentRequestService.onPhoneChanged', () => {
    it('depois de aceitar, trocar o telefone volta a desconhecido e pede de novo', async () => {
        const { service, repository } = setup({ status: 'ACCEPTED' });
        await service.onPhoneChanged('c1', 'p1');
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'WHATSAPP', status: 'UNKNOWN', source: 'SYSTEM' }),
        );
        expect(repository.enqueueRequest).toHaveBeenCalledTimes(1);
    });
});

describe('ConsentRequestService.afterSave', () => {
    it('nunca propaga erro para quem cadastra a contraparte', async () => {
        const { service } = setup({ recentRequests: 3 });
        await expect(service.afterCreate('c1', 'p1')).resolves.toBeUndefined();
    });
});
