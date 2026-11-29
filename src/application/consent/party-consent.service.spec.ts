import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '@/config/env.schema.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IPartyConsentRepository } from '@/domain/consent/party-consent.repository.interface.js';
import { PartyConsentService } from './party-consent.service.js';

const config = {
    get: (key: string) =>
        ({
            ENCRYPTION_KEY: 'c'.repeat(64),
            KONTAL_WEB_URL: 'https://kontal.web.presencia.com.br',
            API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        })[key],
} as unknown as ConfigService<Env, true>;

function setup() {
    const repository: IPartyConsentRepository = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue(undefined),
        party: vi.fn().mockResolvedValue({ id: 'party-1', companyId: 'company-1', name: 'Acme' }),
        requestContext: vi.fn(),
        partiesByPhone: vi.fn(),
        requestsSince: vi.fn(),
        recordRequest: vi.fn(),
        enqueueRequest: vi.fn(),
    };
    return { repository, service: new PartyConsentService(repository, config) };
}

describe('PartyConsentService', () => {
    it('grava o descadastro de e-mail vindo de um link válido', async () => {
        const { repository, service } = setup();
        const links = service.unsubscribeLinks('party-1', 'company-1');
        const token = links.page.split('token=')[1];
        await service.unsubscribeEmail(token);
        expect(repository.set).toHaveBeenCalledWith({
            partyId: 'party-1',
            channel: 'EMAIL',
            status: 'OPTED_OUT',
            source: 'LINK',
        });
    });
    it('o link de um clique aponta para a API e o da página para a web', () => {
        const { service } = setup();
        const links = service.unsubscribeLinks('party-1', 'company-1');
        expect(
            links.page.startsWith('https://kontal.web.presencia.com.br/descadastro?token='),
        ).toBe(true);
        expect(
            links.oneClick.startsWith('https://api.kontal.test/api/v1/public/consent/unsubscribe/'),
        ).toBe(true);
    });
    it('recusa token inválido sem gravar nada', async () => {
        const { repository, service } = setup();
        await expect(service.unsubscribeEmail('lixo.lixo')).rejects.toMatchObject({
            code: ErrorCode.VALIDATION_ERROR,
        });
        expect(repository.set).not.toHaveBeenCalled();
    });
    it('recusa token de contraparte que não é da empresa do token', async () => {
        const { repository, service } = setup();
        vi.mocked(repository.party).mockResolvedValue({
            id: 'party-1',
            companyId: 'outra',
            name: 'Acme',
        });
        const token = service.unsubscribeLinks('party-1', 'company-1').page.split('token=')[1];
        await expect(service.unsubscribeEmail(token)).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
        expect(repository.set).not.toHaveBeenCalled();
    });
    it('descreve o link para a página de confirmação', async () => {
        const { service } = setup();
        const token = service.unsubscribeLinks('party-1', 'company-1').page.split('token=')[1];
        expect(await service.describeUnsubscribe(token)).toEqual({ partyName: 'Acme' });
    });
});

function stateful(initial: Record<string, { status: string; source: string }> = {}) {
    const store = new Map(Object.entries(initial));
    const repository: IPartyConsentRepository = {
        get: vi.fn(async (_party, channel) => {
            const row = store.get(channel);
            return row
                ? ({
                      channel,
                      status: row.status,
                      source: row.source,
                      changedAt: new Date('2026-11-10T12:00:00.000Z'),
                      actorUserId: null,
                  } as never)
                : null;
        }),
        set: vi.fn(async change => {
            store.set(change.channel, { status: change.status, source: change.source });
        }),
        party: vi.fn().mockResolvedValue({ id: 'party-1', companyId: 'company-1', name: 'Acme' }),
        requestContext: vi.fn(),
        partiesByPhone: vi.fn(),
        requestsSince: vi.fn(),
        recordRequest: vi.fn(),
        enqueueRequest: vi.fn(),
    };
    return { repository, store, service: new PartyConsentService(repository, config) };
}

describe('PartyConsentService.setByOwner', () => {
    it('marcar o WhatsApp em uma contraparte desconhecida grava aceito pelo dono', async () => {
        const { service, repository } = stateful();
        await service.setByOwner(
            'company-1',
            'party-1',
            { email: true, whatsapp: true },
            'owner-1',
        );
        expect(repository.set).toHaveBeenCalledWith({
            partyId: 'party-1',
            channel: 'WHATSAPP',
            status: 'ACCEPTED',
            source: 'OWNER',
            actorUserId: 'owner-1',
        });
    });

    it('desmarcar o e-mail descadastra e desmarcar o WhatsApp recusa', async () => {
        const { service, repository } = stateful({
            WHATSAPP: { status: 'ACCEPTED', source: 'BUTTON' },
        });
        await service.setByOwner(
            'company-1',
            'party-1',
            { email: false, whatsapp: false },
            'owner-1',
        );
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'EMAIL', status: 'OPTED_OUT', source: 'OWNER' }),
        );
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'WHATSAPP', status: 'REFUSED', source: 'OWNER' }),
        );
    });

    it('reativar quem recusou por conta própria exige confirmação e não grava nada sem ela', async () => {
        const { service, repository } = stateful({
            WHATSAPP: { status: 'REFUSED', source: 'BUTTON' },
        });
        await expect(
            service.setByOwner('company-1', 'party-1', { email: true, whatsapp: true }, 'owner-1'),
        ).rejects.toMatchObject({
            code: ErrorCode.CONFLICT,
            message: 'Este cliente optou por não receber. Reativar mesmo assim?',
        });
        expect(repository.set).not.toHaveBeenCalled();
    });

    it('com confirmOverride reativa e registra a origem do dono', async () => {
        const { service, repository } = stateful({
            EMAIL: { status: 'OPTED_OUT', source: 'LINK' },
        });
        await service.setByOwner(
            'company-1',
            'party-1',
            { email: true, whatsapp: false, confirmOverride: true },
            'owner-1',
        );
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'EMAIL', status: 'ACCEPTED', source: 'OWNER' }),
        );
    });

    it('reativar o que o próprio dono desligou não pede confirmação', async () => {
        const { service, repository } = stateful({
            WHATSAPP: { status: 'REFUSED', source: 'OWNER' },
        });
        await service.setByOwner(
            'company-1',
            'party-1',
            { email: true, whatsapp: true },
            'owner-1',
        );
        expect(repository.set).toHaveBeenCalledWith(
            expect.objectContaining({ channel: 'WHATSAPP', status: 'ACCEPTED' }),
        );
    });

    it('não altera o que já está como o dono pediu', async () => {
        const { service, repository } = stateful({
            WHATSAPP: { status: 'ACCEPTED', source: 'BUTTON' },
        });
        await service.setByOwner(
            'company-1',
            'party-1',
            { email: true, whatsapp: true },
            'owner-1',
        );
        expect(repository.set).not.toHaveBeenCalled();
    });

    it('contraparte de outra empresa não é encontrada', async () => {
        const { service, repository } = stateful();
        await expect(
            service.setByOwner(
                'outra-empresa',
                'party-1',
                { email: true, whatsapp: true },
                'owner-1',
            ),
        ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
        expect(repository.set).not.toHaveBeenCalled();
    });
});

describe('PartyConsentService.view', () => {
    it('e-mail sem registro aparece como ativo e WhatsApp sem registro como desconhecido', async () => {
        const { service } = stateful();
        const view = await service.view('company-1', 'party-1');
        expect(view.email).toMatchObject({ status: 'ACCEPTED', source: 'SYSTEM', changedAt: null });
        expect(view.whatsapp).toMatchObject({ status: 'UNKNOWN', changedAt: null });
    });
    it('mostra o estado gravado com origem e data', async () => {
        const { service } = stateful({ WHATSAPP: { status: 'ACCEPTED', source: 'OWNER' } });
        const view = await service.view('company-1', 'party-1');
        expect(view.whatsapp).toEqual({
            status: 'ACCEPTED',
            source: 'OWNER',
            changedAt: new Date('2026-11-10T12:00:00.000Z'),
        });
    });
});
