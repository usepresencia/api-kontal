import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
import type { AsaasBillingType } from '@/domain/asaas/asaas-gateway.port.js';
import {
    ASAAS_WEBHOOK_EVENT_REPOSITORY,
    type IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { AsaasSimulatedGateway } from '@/infrastructure/asaas/asaas-simulated.gateway.js';
import { AsaasEventProcessor } from './asaas-event.processor.js';

export interface SimulatedPaymentInput {
    interestValue?: number;
    fineValue?: number;
    discountValue?: number;
    billingType?: AsaasBillingType;
}

/** Paga uma cobrança no Asaas simulado e processa o evento como o webhook real; só em desenvolvimento. */
@Injectable()
export class AsaasDevSimulationService {
    constructor(
        private readonly config: ConfigService<Env, true>,
        private readonly gateway: AsaasSimulatedGateway,
        @Inject(ASAAS_WEBHOOK_EVENT_REPOSITORY)
        private readonly events: IAsaasWebhookEventRepository,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        private readonly processor: AsaasEventProcessor,
    ) {}

    /**
     * @throws NotFoundException fora do modo simulado
     * @throws DomainError CHARGE_NOT_FOUND se o título não tem cobrança
     */
    async simulate(
        companyId: string,
        titleId: string,
        input: SimulatedPaymentInput,
    ): Promise<{ status: string; settled: boolean }> {
        if (!this.config.get('ASAAS_SIMULATED', { infer: true })) throw new NotFoundException();
        const charge = await this.charges.findByTitle(companyId, titleId);
        if (!charge) throw new DomainError(ErrorCode.CHARGE_NOT_FOUND, 'Cobrança não encontrada.');
        this.gateway.simulatePayment(charge.asaasPaymentId, input);
        const event = await this.events.record(charge.integrationId, {
            eventId: `dev-${randomUUID()}`,
            type: 'PAYMENT_RECEIVED',
            asaasPaymentId: charge.asaasPaymentId,
        });
        if (event) await this.processor.process(event.id);
        const after = await this.charges.findByTitle(companyId, titleId);
        return { status: after?.status ?? charge.status, settled: !!after?.settledEntryId };
    }
}
