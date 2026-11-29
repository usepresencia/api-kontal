import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { IAsaasWebhookEventRepository } from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import type {
    ITitleChargeRepository,
    TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { AsaasDevSimulationService } from './asaas-dev-simulation.service.js';
import type { AsaasEventProcessor } from './asaas-event.processor.js';

const charge = {
    id: 'charge-1',
    companyId: 'c1',
    titleId: 't1',
    integrationId: 'i1',
    asaasPaymentId: 'pay_1',
    status: 'PENDING',
    settledEntryId: null,
} as TitleChargeRecord;

function setup(options: { simulated?: boolean; charge?: TitleChargeRecord | null } = {}) {
    const gateway = new AsaasSimulatedGateway();
    const simulate = vi.spyOn(gateway, 'simulatePayment').mockReturnValue({} as never);
    const events = {
        record: vi.fn(async () => ({ id: 'row-1' })),
    } as unknown as IAsaasWebhookEventRepository;
    const found = options.charge === undefined ? charge : options.charge;
    let current = found;
    const charges = {
        findByTitle: vi.fn(async () => current),
    } as unknown as ITitleChargeRepository;
    const processor = {
        process: vi.fn(async () => {
            current = found && { ...found, status: 'RECEIVED', settledEntryId: 'entry-1' };
        }),
    } as unknown as AsaasEventProcessor;
    const config = {
        get: () => options.simulated ?? true,
    } as unknown as ConfigService<Env, true>;
    return {
        service: new AsaasDevSimulationService(config, gateway, events, charges, processor),
        simulate,
        events,
        processor,
    };
}

describe('AsaasDevSimulationService', () => {
    it('fora do modo simulado a rota não existe', async () => {
        const { service, simulate } = setup({ simulated: false });
        await expect(service.simulate('c1', 't1', {})).rejects.toBeInstanceOf(NotFoundException);
        expect(simulate).not.toHaveBeenCalled();
    });

    it('marca a cobrança como paga, registra o evento e processa como o webhook real', async () => {
        const { service, simulate, events, processor } = setup();
        const result = await service.simulate('c1', 't1', {
            interestValue: 12.5,
            billingType: 'BOLETO',
        });
        expect(simulate).toHaveBeenCalledWith('pay_1', {
            interestValue: 12.5,
            billingType: 'BOLETO',
        });
        expect(events.record).toHaveBeenCalledWith(
            'i1',
            expect.objectContaining({ type: 'PAYMENT_RECEIVED', asaasPaymentId: 'pay_1' }),
        );
        expect(processor.process).toHaveBeenCalledWith('row-1');
        expect(result).toEqual({ status: 'RECEIVED', settled: true });
    });

    it('título sem cobrança não pode ser simulado', async () => {
        const { service } = setup({ charge: null });
        await expect(service.simulate('c1', 't1', {})).rejects.toMatchObject({
            code: 'CHARGE_NOT_FOUND',
        });
    });
});
