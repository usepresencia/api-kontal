import { Inject, Injectable } from '@nestjs/common';
import { AsaasIntegrationService } from '@/application/asaas/asaas-integration.service.js';
import {
    ASAAS_GATEWAY,
    type AsaasBillingType,
    type AsaasCredentials,
    type AsaasPayment,
    type AsaasStatementLine,
    type IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import type { IBankFeed } from '@/domain/banking/bank-feed.port.js';
import type { BankConnectionRef, NormalizedMovement } from '@/domain/banking/bank-movement.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import { mapStatementLine } from './asaas-statement.mapper.js';

type Payer = { name: string | null; document: string | null };

const METHODS: Partial<Record<AsaasBillingType, PaymentMethod>> = {
    PIX: 'PIX',
    BOLETO: 'BOLETO',
    CREDIT_CARD: 'CREDIT',
};

/** Banco Asaas: lê o extrato e os pagamentos da conta e os entrega como movimentações. */
@Injectable()
export class AsaasBankFeed implements IBankFeed {
    readonly provider = 'ASAAS' as const;

    constructor(
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        private readonly integration: AsaasIntegrationService,
    ) {}

    async fetchMovements(connection: BankConnectionRef, since: Date, until: Date) {
        const credentials = await this.integration.credentials(connection.companyId);
        const lines = await this.gateway.listStatement(credentials, since, until);
        const payers = new Map<string, Promise<Payer>>();
        const movements: NormalizedMovement[] = [];
        for (const line of lines) {
            movements.push(await this.toMovement(credentials, line, payers));
        }
        return movements;
    }

    async movementFromPayment(connection: BankConnectionRef, externalPaymentId: string) {
        const credentials = await this.integration.credentials(connection.companyId);
        const payment = await this.findPayment(credentials, externalPaymentId, true);
        if (!payment || payment.status !== 'RECEIVED' || !payment.paymentDate) return null;
        const payer = await this.payerOf(credentials, payment.customerId, new Map());
        return mapStatementLine(
            {
                id: payment.id,
                value: payment.value,
                type: 'PAYMENT_RECEIVED',
                date: payment.paymentDate,
                description: '',
                paymentId: payment.id,
                transferId: null,
            },
            payer,
            METHODS[payment.billingType],
        );
    }

    /** Recebimentos de cobrança ganham pagador e meio; as demais linhas seguem como vieram. */
    private async toMovement(
        credentials: AsaasCredentials,
        line: AsaasStatementLine,
        payers: Map<string, Promise<Payer>>,
    ) {
        if (line.type === 'TRANSFER' && line.value < 0 && line.transferId)
            return this.transferOut(credentials, line);
        if (line.type !== 'PAYMENT_RECEIVED' || !line.paymentId) return mapStatementLine(line);
        const payment = await this.findPayment(credentials, line.paymentId);
        if (!payment) return mapStatementLine(line);
        const payer = await this.payerOf(credentials, payment.customerId, payers);
        return mapStatementLine(line, payer, METHODS[payment.billingType]);
    }

    /** Saída por transferência: o favorecido e o meio vêm do detalhe; sem detalhe, fica sem contraparte. */
    private async transferOut(credentials: AsaasCredentials, line: AsaasStatementLine) {
        const recipient = await this.gateway
            .getTransferRecipient(credentials, line.transferId ?? '')
            .catch(() => null);
        if (!recipient) return mapStatementLine(line);
        return mapStatementLine(
            line,
            { name: recipient.name, document: recipient.document },
            recipient.operationType === 'PIX' ? 'PIX' : null,
        );
    }

    /** Pagamento no Asaas; null se não existe. Outras falhas viram null só quando `onlyMissing` é falso. */
    private async findPayment(
        credentials: AsaasCredentials,
        id: string,
        onlyMissing = false,
    ): Promise<AsaasPayment | null> {
        try {
            return await this.gateway.getPayment(credentials, id);
        } catch (error) {
            if (onlyMissing && (error as { status?: number }).status !== 404) throw error;
            return null;
        }
    }

    /** Pagador do cliente do Asaas; falha na consulta devolve um pagador sem nome nem documento. */
    private payerOf(
        credentials: AsaasCredentials,
        customerId: string,
        cache: Map<string, Promise<Payer>>,
    ): Promise<Payer> {
        let payer = cache.get(customerId);
        if (!payer) {
            payer = this.gateway
                .getCustomer(credentials, customerId)
                .then(customer => ({ name: customer.name, document: customer.document }))
                .catch(() => ({ name: null, document: null }));
            cache.set(customerId, payer);
        }
        return payer;
    }
}
