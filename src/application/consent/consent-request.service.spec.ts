import { describe, expect, it, vi } from 'vitest';
import type {
    IPartyConsentRepository,
    PartyRequestContext,
} from '@/domain/consent/party-consent.repository.interface.js';
import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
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
    };
    const sender = {
        sendPurpose: vi.fn(async () => {
            if (options.sendError) throw options.sendError;
        }),
    };
    const defaults = { bindApproved: vi.fn(async () => undefined) };
    const consent = new PartyConsentService(repository, {
        get: () => undefined,
    } as never);
    const service = new ConsentRequestService(
        repository,
        consent,
        sender as never,
        defaults as never,
    );
    return { service, repository, sender, defaults, status: () => status };
}

describe('ConsentRequestService.request', () => {
    it('envia o pedido com nome, dono e empresa e marca como aguardando', async () => {
        const { service, sender, repository, status } = setup();
        expect(await service.request('c1', 'p1')).toBe('SENT');
        expect(sender.sendPurpose).toHaveBeenCalledWith('c1', '(11) 98888-7777', 'consent', {
            RECIPIENT_NAME: 'Acme Comércio',
            OWNER_FIRST_NAME: 'Carlos',
            COMPANY_NAME: 'Kontal Demo',
        });
        expect(repository.recordRequest).toHaveBeenCalledWith('p1');
        expect(status()).toBe('PENDING');
    });

    it('tenta vincular o template aprovado antes de enviar', async () => {
        const { service, defaults } = setup();
        await service.request('c1', 'p1');
        expect(defaults.bindApproved).toHaveBeenCalledWith('c1');
    });

    it('sem conexão ou sem template pronto, pula sem erro e não marca aguardando', async () => {
        const { service, status } = setup({
            sendError: new DomainError(ErrorCode.WHATSAPP_UNAVAILABLE, 'sem conexão'),
        });
        expect(await service.request('c1', 'p1')).toBe('SKIPPED');
        expect(status()).toBeNull();
    });

    it.each([
        ['fornecedor', { context: context({ kind: 'SUPPLIER' }) }],
        ['sem telefone', { context: context({ phone: '' }) }],
        ['telefone inválido', { context: context({ phone: '123' }) }],
        ['já aceitou', { status: 'ACCEPTED' as const }],
    ])('pula sem enviar: %s', async (_name, options) => {
        const { service, sender } = setup(options);
        expect(await service.request('c1', 'p1')).toBe('SKIPPED');
        expect(sender.sendPurpose).not.toHaveBeenCalled();
    });

    it('recusa o quarto pedido em 24 horas', async () => {
        const { service, sender } = setup({ recentRequests: 3 });
        await expect(service.request('c1', 'p1')).rejects.toMatchObject({
            code: ErrorCode.CONFLICT,
        });
        expect(sender.sendPurpose).not.toHaveBeenCalled();
    });

    it('contraparte inexistente não é encontrada', async () => {
        const { service } = setup({ context: null });
        await expect(service.request('c1', 'p1')).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
    });
});

describe('ConsentRequestService.onPhoneChanged', () => {
    it('depois de aceitar, trocar o telefone volta a desconhecido e pede de novo', async () => {
        const { service, sender, repository } = setup({ status: 'ACCEPTED' });
        await service.onPhoneChanged('c1', 'p1');
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'WHATSAPP', status: 'UNKNOWN', source: 'SYSTEM' }),
        );
        expect(sender.sendPurpose).toHaveBeenCalledTimes(1);
    });
});

describe('ConsentRequestService.afterSave', () => {
    it('nunca propaga erro para quem cadastra a contraparte', async () => {
        const { service } = setup({ sendError: new Error('falha qualquer') });
        await expect(service.afterCreate('c1', 'p1')).resolves.toBeUndefined();
    });
});
