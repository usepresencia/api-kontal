import { createHash } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { AccountRef } from '@/domain/billing/account-ref.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type {
    AsaasIntegrationRecord,
    IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { ICredentialCipher } from '@/domain/whatsapp/credential-cipher.port.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { BankConnectionHooks } from '@/application/banking/bank-connection-hooks.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';

const COMPANY = 'company-1';
const OTHER = 'company-2';
const CASH = '11111111-1111-4111-8111-111111111111';
const FEE = '22222222-2222-4222-8222-222222222222';
const input = {
    apiKey: '$aact_hmlg_segredo-da-empresa',
    environment: 'SANDBOX' as const,
    methods: ['PIX', 'BOLETO'] as Array<'PIX' | 'BOLETO'>,
    chargeByDefault: true,
    cashAccountId: CASH,
};
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

function setup(
    options: {
        ref?: Partial<AccountRef> | null;
        fee?: Partial<AccountRef>;
        webhookFails?: boolean;
    } = {},
) {
    const rows = new Map<string, AsaasIntegrationRecord>();
    const repository: IAsaasIntegrationRepository = {
        find: vi.fn(async (companyId: string) => rows.get(companyId) ?? null),
        listConnected: vi.fn(),
        markStatementSynced: vi.fn(),
        findById: vi.fn(
            async (id: string) => [...rows.values()].find(row => row.id === id) ?? null,
        ),
        save: vi.fn(async (record: AsaasIntegrationRecord) => {
            rows.set(record.companyId, record);
            return record;
        }),
        update: vi.fn(async (companyId: string, patch) => {
            const next = { ...rows.get(companyId)!, ...patch };
            rows.set(companyId, next);
            return next;
        }),
        remove: vi.fn(async (companyId: string) => void rows.delete(companyId)),
    };
    const gateway = new AsaasSimulatedGateway();
    const registerWebhook = vi.spyOn(gateway, 'registerWebhook');
    const removeWebhook = vi.spyOn(gateway, 'removeWebhook');
    if (options.webhookFails) registerWebhook.mockRejectedValue(new Error('indisponível'));
    const cipher: ICredentialCipher = {
        configured: () => true,
        encrypt: (value, context) => `enc|${context}|${value}`,
        decrypt: (value, context) => {
            const [, saved, ...rest] = value.split('|');
            if (saved !== context) throw new Error('contexto inválido');
            return rest.join('|');
        },
    };
    const ref: AccountRef | null =
        options.ref === null
            ? null
            : {
                  id: CASH,
                  billingPlanId: 'plan',
                  accountType: 'ANALYTIC',
                  nature: 'ASSET',
                  isActive: true,
                  ...options.ref,
              };
    const feeRef: AccountRef = {
        id: FEE,
        billingPlanId: 'plan',
        accountType: 'ANALYTIC',
        nature: 'EXPENSE',
        isActive: true,
        ...options.fee,
    };
    const accounts = {
        findRefsByIds: vi.fn(async (companyId: string, ids: string[]) =>
            companyId === COMPANY
                ? [ref, feeRef].filter(
                      (item): item is AccountRef => !!item && ids.includes(item.id),
                  )
                : [],
        ),
    } as unknown as IBillingAccountRepository;
    const config = {
        get: (key: string) =>
            ({
                API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
                ASAAS_SIMULATED: true,
            })[key],
    } as unknown as ConfigService<Env, true>;
    const hooks = new BankConnectionHooks();
    const service = new AsaasIntegrationService(
        repository,
        gateway,
        cipher,
        accounts,
        config,
        hooks,
    );
    return { service, hooks, rows, gateway, registerWebhook, removeWebhook, repository };
}

describe('AsaasIntegrationService', () => {
    it('conecta: valida a chave, cifra com o contexto da empresa e guarda só o hash do token', async () => {
        const { service, rows, registerWebhook } = setup();
        const view = await service.connect(COMPANY, 'dono@example.test', input);
        const row = rows.get(COMPANY)!;
        expect(row.apiKeyCiphertext).toBe(`enc|${COMPANY}:asaas|${input.apiKey}`);
        expect(row.apiKeyLast4).toBe('resa');
        const sent = registerWebhook.mock.calls[0][1];
        expect(sent.url).toBe(
            `https://api.kontal.test/api/v1/public/integrations/asaas/webhook/${row.id}`,
        );
        expect(sent.email).toBe('dono@example.test');
        expect(sent.token.length).toBeGreaterThanOrEqual(32);
        expect(row.webhookTokenHash).toBe(sha(sent.token));
        expect(view).toMatchObject({ status: 'CONNECTED', webhookStatus: 'OK', simulated: true });
        expect(view.webhook).toBeUndefined();
        expect(JSON.stringify(view)).not.toContain('segredo');
    });

    it('quando o registro do webhook falha, fica manual e devolve a URL e o token uma vez', async () => {
        const { service, rows } = setup({ webhookFails: true });
        const view = await service.connect(COMPANY, 'dono@example.test', input);
        expect(view.webhookStatus).toBe('MANUAL');
        expect(view.webhook).toEqual({
            url: `https://api.kontal.test/api/v1/public/integrations/asaas/webhook/${view.id}`,
            token: expect.any(String),
        });
        expect(rows.get(COMPANY)!.webhookTokenHash).toBe(sha(view.webhook!.token));
        expect((await service.get(COMPANY))!.webhook).toBeUndefined();
    });

    it('chave inválida não grava nada', async () => {
        const { service, rows } = setup();
        await expect(
            service.connect(COMPANY, 'dono@example.test', { ...input, apiKey: '   ' }),
        ).rejects.toMatchObject({ code: 'ASAAS_KEY_INVALID' });
        expect(rows.size).toBe(0);
    });

    it.each([
        ['conta de outra empresa', null],
        ['conta inativa', { isActive: false }],
        ['conta sintética', { accountType: 'SYNTHETIC' as const }],
        ['conta que não é de ativo', { nature: 'REVENUE' as const }],
    ])('recusa %s como conta do Asaas', async (_name, ref) => {
        const { service, rows } = setup({ ref });
        await expect(service.connect(COMPANY, 'dono@example.test', input)).rejects.toMatchObject({
            code: 'ASAAS_ACCOUNT_INVALID',
        });
        expect(rows.size).toBe(0);
    });

    it('conectar de novo mantém o id, troca a chave e remove o webhook antigo', async () => {
        const { service, rows, removeWebhook } = setup();
        const first = await service.connect(COMPANY, 'dono@example.test', input);
        const firstWebhook = rows.get(COMPANY)!.webhookId;
        const second = await service.connect(COMPANY, 'dono@example.test', {
            ...input,
            apiKey: '$aact_hmlg_outra-chave-9999',
        });
        expect(second.id).toBe(first.id);
        expect(rows.size).toBe(1);
        expect(removeWebhook).toHaveBeenCalledWith(expect.anything(), firstWebhook);
        expect(second.apiKeyLast4).toBe('9999');
    });

    it('get nunca devolve a chave e devolve null sem integração', async () => {
        const { service } = setup();
        await expect(service.get(COMPANY)).resolves.toBeNull();
        await service.connect(COMPANY, 'dono@example.test', input);
        const view = await service.get(COMPANY);
        expect(JSON.stringify(view)).not.toContain('segredo');
        expect(view).toMatchObject({ apiKeyLast4: expect.any(String), methods: ['PIX', 'BOLETO'] });
    });

    it('update troca meios, padrão e conta, validando a conta', async () => {
        const { service, rows } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        await service.update(COMPANY, { methods: ['CREDIT_CARD'], chargeByDefault: false });
        expect(rows.get(COMPANY)).toMatchObject({
            methods: ['CREDIT_CARD'],
            chargeByDefault: false,
        });
        await expect(service.update(OTHER, { chargeByDefault: true })).rejects.toMatchObject({
            code: 'ASAAS_NOT_CONNECTED',
        });
    });

    it('update grava a conta de tarifas de despesa e a remove com null', async () => {
        const { service, rows } = setup();
        const connected = await service.connect(COMPANY, 'dono@example.test', input);
        expect(connected.feeAccountId).toBeNull();
        const view = await service.update(COMPANY, { feeAccountId: FEE });
        expect(view.feeAccountId).toBe(FEE);
        expect(rows.get(COMPANY)!.feeAccountId).toBe(FEE);
        expect((await service.update(COMPANY, { feeAccountId: null })).feeAccountId).toBeNull();
    });

    it.each([
        ['conta inativa', { isActive: false }],
        ['conta sintética', { accountType: 'SYNTHETIC' as const }],
        ['conta que não é de despesa', { nature: 'ASSET' as const }],
    ])('recusa %s como conta de tarifas', async (_name, fee) => {
        const { service, rows } = setup({ fee });
        await service.connect(COMPANY, 'dono@example.test', input);
        await expect(service.update(COMPANY, { feeAccountId: FEE })).rejects.toMatchObject({
            code: 'ASAAS_ACCOUNT_INVALID',
        });
        expect(rows.get(COMPANY)!.feeAccountId).toBeNull();
    });

    it('recusa conta de tarifas de outra empresa ou inexistente', async () => {
        const { service } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        await expect(
            service.update(COMPANY, { feeAccountId: '33333333-3333-4333-8333-333333333333' }),
        ).rejects.toMatchObject({ code: 'ASAAS_ACCOUNT_INVALID' });
    });

    it('configurar uma nova conta de tarifas avisa o ouvinte uma vez; a mesma conta ou null não', async () => {
        const { service, hooks } = setup();
        const listener = vi.fn(() => Promise.resolve());
        hooks.onFeeAccountSet(listener);
        await service.connect(COMPANY, 'dono@example.test', input);
        await service.update(COMPANY, { chargeByDefault: false });
        expect(listener).not.toHaveBeenCalled();
        await service.update(COMPANY, { feeAccountId: FEE });
        expect(listener).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenCalledWith(COMPANY);
        await service.update(COMPANY, { feeAccountId: FEE });
        await service.update(COMPANY, { feeAccountId: null });
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('falha do ouvinte não derruba a configuração', async () => {
        const { service, hooks, rows } = setup();
        hooks.onFeeAccountSet(() => Promise.reject(new Error('fora')));
        await service.connect(COMPANY, 'dono@example.test', input);
        await expect(service.update(COMPANY, { feeAccountId: FEE })).resolves.toBeDefined();
        expect(rows.get(COMPANY)!.feeAccountId).toBe(FEE);
    });

    it('credentials decifra a chave só com o contexto da empresa', async () => {
        const { service } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        await expect(service.credentials(COMPANY)).resolves.toEqual({
            apiKey: input.apiKey,
            environment: 'SANDBOX',
        });
        await expect(service.credentials(OTHER)).rejects.toMatchObject({
            code: 'ASAAS_NOT_CONNECTED',
        });
    });

    it('reconectar o webhook gera um token novo e troca o hash', async () => {
        const { service, rows } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        const before = rows.get(COMPANY)!.webhookTokenHash;
        await service.reconnectWebhook(COMPANY, 'dono@example.test');
        expect(rows.get(COMPANY)!.webhookTokenHash).not.toBe(before);
    });

    it('testar a conexão marca o erro quando a chave deixou de valer', async () => {
        const { service, gateway, rows } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        vi.spyOn(gateway, 'validate').mockRejectedValue(new Error('401'));
        const view = await service.testConnection(COMPANY);
        expect(view.status).toBe('ERROR');
        expect(rows.get(COMPANY)!.status).toBe('ERROR');
    });

    it('desconectar remove o webhook e a integração, mesmo se o Asaas falhar', async () => {
        const { service, gateway, rows } = setup();
        await service.connect(COMPANY, 'dono@example.test', input);
        vi.spyOn(gateway, 'removeWebhook').mockRejectedValue(new Error('fora do ar'));
        await service.disconnect(COMPANY);
        expect(rows.size).toBe(0);
    });
});
