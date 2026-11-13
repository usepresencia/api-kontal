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
            KONTAL_WEB_URL: 'https://app.kontal.test',
            API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        })[key],
} as unknown as ConfigService<Env, true>;

function setup() {
    const repository: IPartyConsentRepository = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue(undefined),
        party: vi.fn().mockResolvedValue({ id: 'party-1', companyId: 'company-1', name: 'Acme' }),
        requestContext: vi.fn(),
        requestsSince: vi.fn(),
        recordRequest: vi.fn(),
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
        expect(links.page.startsWith('https://app.kontal.test/descadastro?token=')).toBe(true);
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
