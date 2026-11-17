import { describe, expect, it, vi } from 'vitest';
import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import type {
    IMemberConsentRepository,
    MemberRequestContext,
} from '@/domain/consent/member-consent.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { MemberConsentService } from './member-consent.service.js';

const context = (partial: Partial<MemberRequestContext> = {}): MemberRequestContext => ({
    name: 'Ana Lima',
    phone: '(11) 98888-7777',
    ownerFirstName: 'Carlos',
    companyName: 'Kontal Demo',
    ...partial,
});

function setup(
    options: {
        status?: ConsentStatus | null;
        context?: MemberRequestContext | null;
        sendError?: Error;
    } = {},
) {
    let status = options.status ?? null;
    const repository: IMemberConsentRepository = {
        get: vi.fn(async () => status),
        set: vi.fn(async (_c, _u, next) => {
            status = next;
        }),
        requestContext: vi.fn(async () =>
            options.context === undefined ? context() : options.context,
        ),
        membersByPhone: vi.fn(),
        enqueueRequest: vi.fn(async () => undefined),
        companiesOf: vi.fn(async () => ['c1', 'c2']),
    };
    const sender = {
        sendTemplate: vi.fn(async () => {
            if (options.sendError) throw options.sendError;
        }),
    };
    const service = new MemberConsentService(repository, sender as never);
    return { service, repository, sender, status: () => status };
}

describe('MemberConsentService.deliver', () => {
    it('envia o template de consentimento ao membro e marca aguardando', async () => {
        const { service, sender, status } = setup();
        expect(await service.deliver('c1', 'u1')).toBe('SENT');
        expect(sender.sendTemplate).toHaveBeenCalledWith('c1', '(11) 98888-7777', 'consent', null, {
            RECIPIENT_NAME: 'Ana Lima',
            RECIPIENT_PHONE: '(11) 98888-7777',
            OWNER_FIRST_NAME: 'Carlos',
            COMPANY_NAME: 'Kontal Demo',
        });
        expect(status()).toBe('PENDING');
    });

    it.each([
        ['sem telefone', { context: context({ phone: null }) }],
        ['já aceitou', { status: 'ACCEPTED' as const }],
        ['deixou a empresa', { context: null }],
    ])('não envia: %s', async (_name, options) => {
        const { service, sender } = setup(options);
        expect(await service.deliver('c1', 'u1')).toBe('SKIPPED');
        expect(sender.sendTemplate).not.toHaveBeenCalled();
    });

    it('empresa sem WhatsApp não envia e não marca aguardando', async () => {
        const { service, status } = setup({
            sendError: new DomainError(ErrorCode.WHATSAPP_UNAVAILABLE, 'sem conexão'),
        });
        expect(await service.deliver('c1', 'u1')).toBe('SKIPPED');
        expect(status()).toBeNull();
    });
});

describe('MemberConsentService.onPhoneChanged', () => {
    it('trocar o telefone volta a desconhecido e pede de novo em cada empresa', async () => {
        const { service, repository } = setup({ status: 'ACCEPTED' });
        await service.onPhoneChanged('u1');
        expect(repository.set).toHaveBeenCalledWith('c1', 'u1', 'UNKNOWN', 'SYSTEM');
        expect(repository.set).toHaveBeenCalledWith('c2', 'u1', 'UNKNOWN', 'SYSTEM');
        expect(repository.enqueueRequest).toHaveBeenCalledWith('c1', 'u1');
        expect(repository.enqueueRequest).toHaveBeenCalledWith('c2', 'u1');
    });
});

describe('MemberConsentService.canReceive', () => {
    it.each([
        [null, true],
        ['UNKNOWN', true],
        ['PENDING', true],
        ['ACCEPTED', true],
        ['REFUSED', false],
    ] as const)('consentimento %s → %s', async (status, expected) => {
        const { service } = setup({ status });
        expect(await service.canReceive('c1', 'u1')).toBe(expected);
    });
});
