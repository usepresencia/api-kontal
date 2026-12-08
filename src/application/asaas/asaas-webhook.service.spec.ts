import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
    AsaasIntegrationRecord,
    IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { IAsaasWebhookEventRepository } from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import { AsaasWebhookService } from './asaas-webhook.service.js';

const TOKEN = 'token-secreto-do-webhook-com-mais-de-32-caracteres';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const body = { id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } };

const integration = (overrides: Partial<AsaasIntegrationRecord> = {}): AsaasIntegrationRecord => ({
    id: 'integration-1',
    companyId: 'company-1',
    environment: 'SANDBOX',
    apiKeyCiphertext: 'x',
    apiKeyLast4: '1234',
    webhookTokenHash: sha(TOKEN),
    webhookId: 'wh',
    webhookStatus: 'OK',
    methods: ['PIX'],
    chargeByDefault: true,
    cashAccountId: 'cash',
    feeAccountId: null,
    status: 'CONNECTED',
    connectedAt: new Date('2026-11-01T00:00:00.000Z'),
    statementSyncedAt: null,
    ...overrides,
});

function setup(options: { row?: AsaasIntegrationRecord | null; companyActive?: boolean } = {}) {
    const row = options.row === undefined ? integration() : options.row;
    const integrations = {
        findById: vi.fn(async (id: string) => (row && id === row.id ? row : null)),
    } as unknown as IAsaasIntegrationRepository;
    const seen = new Set<string>();
    const events = {
        record: vi.fn(async (integrationId: string, event: { eventId: string }) => {
            const key = `${integrationId}:${event.eventId}`;
            if (seen.has(key)) return null;
            seen.add(key);
            return { id: `row-${seen.size}` };
        }),
    } as unknown as IAsaasWebhookEventRepository;
    const companies = {
        findById: vi.fn(async () => ({ isActive: options.companyActive ?? true })),
    } as unknown as ICompanyRepository;
    return { service: new AsaasWebhookService(integrations, events, companies), events };
}

describe('AsaasWebhookService.receive', () => {
    it('com o token certo grava o evento', async () => {
        const { service, events } = setup();
        await expect(service.receive('integration-1', TOKEN, body)).resolves.toBe('ACCEPTED');
        expect(events.record).toHaveBeenCalledWith('integration-1', {
            eventId: 'evt_1',
            type: 'PAYMENT_RECEIVED',
            asaasPaymentId: 'pay_1',
        });
    });

    it('o mesmo evento duas vezes grava uma só', async () => {
        const { service, events } = setup();
        await service.receive('integration-1', TOKEN, body);
        await expect(service.receive('integration-1', TOKEN, body)).resolves.toBe('IGNORED');
        expect(events.record).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['token errado', 'outro-token'],
        ['token ausente', undefined],
        ['token de tamanho diferente', 'x'],
    ])('%s dá 401 e nada é gravado', async (_name, token) => {
        const { service, events } = setup();
        await expect(service.receive('integration-1', token, body)).rejects.toBeInstanceOf(
            UnauthorizedException,
        );
        expect(events.record).not.toHaveBeenCalled();
    });

    it('integração inexistente e desconectada dão o mesmo 401', async () => {
        const unknown = setup({ row: null });
        await expect(unknown.service.receive('integration-1', TOKEN, body)).rejects.toThrow(
            'Não autorizado.',
        );
        const disconnected = setup({
            row: integration({ status: 'DISCONNECTED', webhookTokenHash: '' }),
        });
        await expect(disconnected.service.receive('integration-1', TOKEN, body)).rejects.toThrow(
            'Não autorizado.',
        );
        await expect(disconnected.service.receive('integration-1', '', body)).rejects.toThrow(
            'Não autorizado.',
        );
    });

    it('empresa inativa é ignorada com sucesso, para o Asaas não pausar a fila', async () => {
        const { service, events } = setup({ companyActive: false });
        await expect(service.receive('integration-1', TOKEN, body)).resolves.toBe('IGNORED');
        expect(events.record).not.toHaveBeenCalled();
    });

    it('evento sem pagamento é ignorado; corpo inválido é 400 só depois da autenticação', async () => {
        const { service, events } = setup();
        await expect(
            service.receive('integration-1', TOKEN, { id: 'evt_2', event: 'TRANSFER_DONE' }),
        ).resolves.toBe('IGNORED');
        expect(events.record).not.toHaveBeenCalled();
        await expect(
            service.receive('integration-1', TOKEN, { lixo: true }),
        ).rejects.toBeInstanceOf(BadRequestException);
        await expect(
            service.receive('integration-1', 'errado', { lixo: true }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });
});
