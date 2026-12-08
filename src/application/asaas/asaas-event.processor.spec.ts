import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import type {
    AsaasWebhookEventRecord,
    IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import type {
    ITitleChargeRepository,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import type { AsaasIntegrationService } from './asaas-integration.service.js';
import { AsaasEventProcessor } from './asaas-event.processor.js';

const credentials = { apiKey: 'chave', environment: 'SANDBOX' } as const;
const event = (overrides: Partial<AsaasWebhookEventRecord> = {}): AsaasWebhookEventRecord => ({
    id: 'row-1',
    integrationId: 'integration-1',
    eventId: 'evt_1',
    type: 'PAYMENT_RECEIVED',
    asaasPaymentId: 'pay_1',
    attempts: 0,
    lastAttemptAt: null,
    processedAt: null,
    ...overrides,
});
const charge: TitleChargeRecord = {
    id: 'charge-1',
    companyId: 'company-1',
    titleId: 'title-1',
    integrationId: 'integration-1',
    asaasPaymentId: 'pay_1',
    asaasCustomerId: 'cus_1',
    publicToken: 't',
    methods: ['PIX'],
    billingType: 'PIX',
    status: 'PENDING',
    amount: 1000,
    invoiceUrl: 'x',
    outdated: false,
    lastError: null,
    settledEntryId: null,
    paidMethod: null,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};
const remote = (overrides: Partial<AsaasPayment> = {}): AsaasPayment => ({
    id: 'pay_1',
    customerId: 'cus_1',
    status: 'RECEIVED',
    billingType: 'PIX',
    originalValue: 1000,
    value: 1000,
    interestValue: 0,
    fineValue: 0,
    discountValue: 0,
    dueDate: '2026-11-10',
    paymentDate: '2026-11-14',
    invoiceUrl: 'x',
    externalReference: 'title-1',
    ...overrides,
});

function setup(
    options: {
        row?: AsaasWebhookEventRecord | null;
        charge?: TitleChargeRecord | null;
        integration?: Partial<AsaasIntegrationRecord> | null;
        payment?: AsaasPayment;
    } = {},
) {
    const row = options.row === undefined ? event() : options.row;
    const events = {
        findById: vi.fn(async () => row),
        startAttempt: vi.fn(),
        markProcessed: vi.fn(),
    } as unknown as IAsaasWebhookEventRepository;
    const integrationRow =
        options.integration === null
            ? null
            : ({
                  id: 'integration-1',
                  companyId: 'company-1',
                  status: 'CONNECTED',
                  ...options.integration,
              } as AsaasIntegrationRecord);
    const integrations = {
        findIntegration: vi.fn(async () => integrationRow),
        credentials: vi.fn(async () => credentials),
    } as unknown as AsaasIntegrationService;
    const charges = {
        findByPayment: vi.fn(async () => (options.charge === undefined ? charge : options.charge)),
        update: vi.fn(),
    } as unknown as ITitleChargeRepository;
    const gateway = new AsaasSimulatedGateway();
    vi.spyOn(gateway, 'getPayment').mockResolvedValue(options.payment ?? remote());
    const settlement = { settle: vi.fn(async () => ({ result: 'SETTLED', entryId: 'e' })) };
    const bank = { syncPayment: vi.fn(async () => undefined) };
    return {
        processor: new AsaasEventProcessor(
            events,
            integrations,
            charges,
            gateway,
            settlement as never,
            bank as never,
        ),
        events,
        charges,
        gateway,
        settlement,
        bank,
        integrationRow,
    };
}

describe('AsaasEventProcessor.process', () => {
    it('pagamento recebido: consulta o Asaas e baixa', async () => {
        const { processor, settlement, events, gateway } = setup();
        await processor.process('row-1');
        expect(gateway.getPayment).toHaveBeenCalledWith(credentials, 'pay_1');
        expect(settlement.settle).toHaveBeenCalledWith(
            'charge-1',
            expect.objectContaining({ id: 'pay_1' }),
        );
        expect(events.markProcessed).toHaveBeenCalledWith('row-1');
        expect(events.startAttempt).toHaveBeenCalledWith('row-1');
    });

    it('usa o estado consultado no Asaas, não o tipo do evento', async () => {
        const { processor, settlement } = setup({
            row: event({ type: 'PAYMENT_RECEIVED' }),
            payment: remote({ status: 'PENDING' }),
        });
        await processor.process('row-1');
        expect(settlement.settle).not.toHaveBeenCalled();
    });

    it('PIX confirmado só atualiza o status; cartão confirmado baixa', async () => {
        const pix = setup({ payment: remote({ status: 'CONFIRMED', billingType: 'PIX' }) });
        await pix.processor.process('row-1');
        expect(pix.settlement.settle).not.toHaveBeenCalled();
        expect(pix.charges.update).toHaveBeenCalledWith('charge-1', { status: 'CONFIRMED' });
        const card = setup({
            payment: remote({ status: 'CONFIRMED', billingType: 'CREDIT_CARD' }),
        });
        await card.processor.process('row-1');
        expect(card.settlement.settle).toHaveBeenCalledTimes(1);
    });

    it('cobrança excluída no Asaas fica cancelada sem baixar', async () => {
        const { processor, settlement, charges, gateway } = setup({
            row: event({ type: 'PAYMENT_DELETED' }),
        });
        await processor.process('row-1');
        expect(charges.update).toHaveBeenCalledWith('charge-1', { status: 'CANCELLED' });
        expect(settlement.settle).not.toHaveBeenCalled();
        expect(gateway.getPayment).not.toHaveBeenCalled();
    });

    it('pagamento desconhecido, integração desconectada e evento já processado só encerram', async () => {
        for (const options of [
            { charge: null },
            { integration: { status: 'DISCONNECTED' as const } },
            { row: event({ processedAt: new Date() }) },
        ]) {
            const { processor, settlement, events } = setup(options);
            await processor.process('row-1');
            expect(settlement.settle).not.toHaveBeenCalled();
            if (!('row' in options)) expect(events.markProcessed).toHaveBeenCalledWith('row-1');
        }
    });

    it('pagamento recebido sem cobrança do Kontal vai para a conciliação bancária', async () => {
        const { processor, bank, events, settlement, integrationRow } = setup({ charge: null });
        await processor.process('row-1');
        expect(bank.syncPayment).toHaveBeenCalledWith(integrationRow?.id, 'pay_1');
        expect(settlement.settle).not.toHaveBeenCalled();
        expect(events.markProcessed).toHaveBeenCalledWith('row-1');
    });

    it('outros eventos sem cobrança, e integração desconectada, não vão ao banco', async () => {
        for (const options of [
            { charge: null, row: event({ type: 'PAYMENT_CREATED' }) },
            { charge: null, integration: { status: 'DISCONNECTED' as const } },
        ]) {
            const { processor, bank, events } = setup(options);
            await processor.process('row-1');
            expect(bank.syncPayment).not.toHaveBeenCalled();
            expect(events.markProcessed).toHaveBeenCalledWith('row-1');
        }
    });

    it('falha na conciliação sobe o erro e não marca como processado', async () => {
        const { processor, bank, events } = setup({ charge: null });
        bank.syncPayment.mockRejectedValue(new Error('banco fora'));
        await expect(processor.process('row-1')).rejects.toThrow('banco fora');
        expect(events.markProcessed).not.toHaveBeenCalled();
    });

    it('falha ao consultar o Asaas sobe o erro e não marca como processado', async () => {
        const { processor, events, gateway } = setup();
        vi.spyOn(gateway, 'getPayment').mockRejectedValue(new Error('Asaas: fora do ar'));
        await expect(processor.process('row-1')).rejects.toThrow('Asaas');
        expect(events.markProcessed).not.toHaveBeenCalled();
    });
});
