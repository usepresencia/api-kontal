import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import type { ChargeService } from './charge.service.js';
import { ChargeHooksService } from './charge-hooks.service.js';

const integration = (chargeByDefault: boolean) =>
    ({ id: 'i', chargeByDefault, status: 'CONNECTED' }) as AsaasIntegrationRecord;

function setup(options: { integration?: AsaasIntegrationRecord | null; fail?: boolean } = {}) {
    const charges = {
        create: vi.fn(async () => ({})),
        cancel: vi.fn(async () => undefined),
        reissue: vi.fn(async () => ({})),
        syncTitle: vi.fn(async () => undefined),
        get: vi.fn(async () => ({}) as object | null),
        snapshot: vi.fn(async () => null as { asaasPaymentId: string } | null),
        cancelDetached: vi.fn(async () => undefined),
    };
    if (options.fail) for (const fn of Object.values(charges)) fn.mockRejectedValue(new Error('x'));
    const integrations = {
        find: vi.fn(async () =>
            options.integration === undefined ? integration(true) : options.integration,
        ),
    } as unknown as AsaasIntegrationService;
    const hooks = new ChargeHooksService(charges as unknown as ChargeService, integrations);
    return { hooks, charges };
}

describe('ChargeHooksService', () => {
    it('cria a cobrança de título novo quando o padrão da integração está ligado', async () => {
        const { hooks, charges } = setup();
        await hooks.afterTitleCreated('c', 't', 'INCOME', undefined);
        expect(charges.create).toHaveBeenCalledWith('c', 't', {});
    });

    it('devolve o motivo quando a cobrança pedida não pôde ser criada', async () => {
        const { hooks, charges } = setup();
        charges.create.mockRejectedValue(
            new DomainError(ErrorCode.CHARGE_NOT_POSSIBLE, 'A contraparte precisa de CPF ou CNPJ.'),
        );
        await expect(hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: true })).resolves.toBe(
            'A contraparte precisa de CPF ou CNPJ.',
        );
    });

    it('falha inesperada do Asaas vira um motivo genérico, sem texto técnico', async () => {
        const { hooks, charges } = setup();
        charges.create.mockRejectedValue(new Error('ECONNRESET 10.0.0.1'));
        await expect(hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: true })).resolves.toBe(
            'Não foi possível gerar a cobrança agora; gere pelo título.',
        );
    });

    it('sem nada a fazer ou com cobrança criada não há aviso', async () => {
        const { hooks } = setup();
        await expect(
            hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: true }),
        ).resolves.toBeNull();
        await expect(
            hooks.afterTitleCreated('c', 't', 'EXPENSE', { enabled: true }),
        ).resolves.toBeNull();
    });

    it('respeita o pedido explícito do título, ligado ou desligado', async () => {
        const off = setup();
        await off.hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: false });
        expect(off.charges.create).not.toHaveBeenCalled();
        const on = setup({ integration: integration(false) });
        await on.hooks.afterTitleCreated('c', 't', 'INCOME', {
            enabled: true,
            methods: ['PIX'],
        });
        expect(on.charges.create).toHaveBeenCalledWith('c', 't', { methods: ['PIX'] });
    });

    it('não cria para conta a pagar nem sem integração', async () => {
        const payable = setup();
        await payable.hooks.afterTitleCreated('c', 't', 'EXPENSE', { enabled: true });
        expect(payable.charges.create).not.toHaveBeenCalled();
        const none = setup({ integration: null });
        await none.hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: true });
        expect(none.charges.create).not.toHaveBeenCalled();
    });

    it('baixa manual cancela; com saldo restante, reemite', async () => {
        const full = setup();
        await full.hooks.afterManualSettlement('c', 't', 0);
        expect(full.charges.cancel).toHaveBeenCalledWith('c', 't');
        expect(full.charges.reissue).not.toHaveBeenCalled();
        const partial = setup();
        await partial.hooks.afterManualSettlement('c', 't', 5000);
        expect(partial.charges.reissue).toHaveBeenCalledWith('c', 't');
        expect(partial.charges.cancel).not.toHaveBeenCalled();
    });

    it('baixa manual sem cobrança não faz nada', async () => {
        const { hooks, charges } = setup();
        charges.get.mockResolvedValue(null);
        await hooks.afterManualSettlement('c', 't', 100);
        expect(charges.reissue).not.toHaveBeenCalled();
        expect(charges.cancel).not.toHaveBeenCalled();
    });

    it('nenhuma falha sobe para quem chamou', async () => {
        const { hooks } = setup({ fail: true });
        await expect(
            hooks.afterTitleCreated('c', 't', 'INCOME', { enabled: true }),
        ).resolves.toEqual(expect.any(String));
        await expect(hooks.afterTitleUpdated('c', 't')).resolves.toBeUndefined();
        await expect(hooks.afterManualSettlement('c', 't', 100)).resolves.toBeUndefined();
        await expect(hooks.afterManualSettlement('c', 't', 0)).resolves.toBeUndefined();
    });

    it('excluir o título cancela no Asaas a cobrança capturada antes da exclusão', async () => {
        const { hooks, charges } = setup();
        charges.snapshot.mockResolvedValue({ asaasPaymentId: 'pay_1' });
        const snapshot = await hooks.beforeTitleDeleted('c', 't');
        expect(snapshot).toEqual({ asaasPaymentId: 'pay_1' });
        await hooks.afterTitleDeleted('c', snapshot);
        expect(charges.cancelDetached).toHaveBeenCalledWith('c', 'pay_1');
        await hooks.afterTitleDeleted('c', null);
        expect(charges.cancelDetached).toHaveBeenCalledTimes(1);
    });
});
