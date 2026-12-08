import { Inject, Injectable } from '@nestjs/common';
import {
    ASAAS_GATEWAY,
    type AsaasPayment,
    type IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import {
    ASAAS_WEBHOOK_EVENT_REPOSITORY,
    type IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ChargeStatus,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { isPaid } from '@/domain/asaas/asaas-payment-state.js';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { AutoSettlementService } from './auto-settlement.service.js';

const STATUS: Partial<Record<AsaasPayment['status'], ChargeStatus>> = {
    PENDING: 'PENDING',
    CONFIRMED: 'CONFIRMED',
    RECEIVED: 'RECEIVED',
    OVERDUE: 'OVERDUE',
};

/**
 * Processa um evento do Asaas já gravado: consulta o pagamento e, se pago, dá a baixa. Pagamento
 * recebido que não é cobrança do Kontal segue para a conciliação bancária.
 */
@Injectable()
export class AsaasEventProcessor {
    constructor(
        @Inject(ASAAS_WEBHOOK_EVENT_REPOSITORY)
        private readonly events: IAsaasWebhookEventRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        private readonly settlement: AutoSettlementService,
        private readonly bank: BankSyncService,
    ) {}

    /** Erros sobem para a fila tentar de novo; o evento só é encerrado quando o trabalho termina. */
    async process(eventRowId: string): Promise<void> {
        const row = await this.events.findById(eventRowId);
        if (!row || row.processedAt) return;
        await this.events.startAttempt(row.id);
        const integration = await this.integrations.findIntegration(row.integrationId);
        const charge =
            integration && integration.status !== 'DISCONNECTED'
                ? await this.charges.findByPayment(integration.id, row.asaasPaymentId)
                : null;
        if (!integration || !charge) {
            if (
                integration &&
                integration.status !== 'DISCONNECTED' &&
                row.type === 'PAYMENT_RECEIVED'
            )
                await this.bank.syncPayment(integration.id, row.asaasPaymentId);
            await this.events.markProcessed(row.id);
            return;
        }
        if (row.type === 'PAYMENT_DELETED') {
            if (charge.status === 'PENDING' || charge.status === 'OVERDUE')
                await this.charges.update(charge.id, { status: 'CANCELLED' });
            await this.events.markProcessed(row.id);
            return;
        }
        const payment = await this.gateway.getPayment(
            await this.integrations.credentials(integration.companyId),
            row.asaasPaymentId,
        );
        if (isPaid(payment)) await this.settlement.settle(charge.id, payment);
        else {
            const status = STATUS[payment.status];
            if (status && status !== charge.status)
                await this.charges.update(charge.id, { status });
        }
        await this.events.markProcessed(row.id);
    }
}
