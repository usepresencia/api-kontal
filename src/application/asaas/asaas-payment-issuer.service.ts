import { Inject, Injectable } from '@nestjs/common';
import {
    ASAAS_GATEWAY,
    type AsaasBillingType,
    type AsaasCredentials,
    type AsaasMethod,
    type AsaasPayment,
    type IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasIntegrationRecord } from '@/domain/asaas/asaas-integration.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { IClock } from '@/domain/clock.js';
import type { TitleEntity } from '@/domain/entities/title.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import type { IPartyRepository } from '@/domain/repositories/party.repository.interface.js';
import { PARTY_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';
import { asaasFailure, notPossible } from './charge.errors.js';
import { toReais } from '@/domain/money.js';

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Cria o pagamento de um título no Asaas, com o cliente dele, e monta os campos da cobrança. */
@Injectable()
export class AsaasPaymentIssuer {
    constructor(
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(PARTY_REPOSITORY) private readonly parties: IPartyRepository,
        @Inject(CLOCK) private readonly clock: IClock,
    ) {}

    /**
     * Cria o pagamento do saldo do título nos meios informados.
     * @throws DomainError CHARGE_NOT_POSSIBLE, ASAAS_REQUEST_FAILED
     */
    async issue(
        integration: AsaasIntegrationRecord,
        credentials: AsaasCredentials,
        title: TitleEntity,
        methods: AsaasMethod[],
    ): Promise<AsaasPayment> {
        try {
            const customerId = await this.customerFor(integration, credentials, title);
            const billingType: AsaasBillingType = methods.length === 1 ? methods[0] : 'UNDEFINED';
            return await this.gateway.createPayment(credentials, {
                customerId,
                billingType,
                value: toReais(title.remainingAmount),
                dueDate: this.dueDate(title),
                description: title.description.slice(0, 500),
                externalReference: title.id,
            });
        } catch (error) {
            if (error instanceof DomainError) throw error;
            throw asaasFailure();
        }
    }

    /** Vencimento a enviar ao Asaas: o do título, ou hoje quando ele já passou. */
    dueDate(title: TitleEntity): string {
        const today = this.clock.today();
        return isoDay(title.expirationDate < today ? today : title.expirationDate);
    }

    /** Campos da cobrança local que espelham o pagamento criado no Asaas. */
    fields(
        integration: AsaasIntegrationRecord,
        payment: AsaasPayment,
        methods: AsaasMethod[],
        title: TitleEntity,
    ) {
        return {
            integrationId: integration.id,
            asaasPaymentId: payment.id,
            asaasCustomerId: payment.customerId,
            methods,
            billingType: payment.billingType === 'UNDEFINED' ? null : payment.billingType,
            status: 'PENDING' as const,
            amount: toReais(title.remainingAmount),
            invoiceUrl: payment.invoiceUrl,
            outdated: false,
            lastError: null,
        };
    }

    private async customerFor(
        integration: AsaasIntegrationRecord,
        credentials: AsaasCredentials,
        title: TitleEntity,
    ): Promise<string> {
        const known = await this.charges.customerIdForParty(
            integration.id,
            title.partyId,
            integration.connectedAt,
        );
        if (known) return known;
        const found = await this.parties.findById(title.companyId, title.partyId);
        if (!found) throw notPossible('Cliente do título não encontrado.');
        const { party } = found;
        if (![11, 14].includes(party.document.length))
            throw notPossible('O cliente precisa de um CPF ou CNPJ válido.');
        const { id } = await this.gateway.createCustomer(credentials, {
            name: party.name,
            document: party.document,
            email: party.email,
            phone: party.phone,
            externalReference: party.id,
        });
        return id;
    }
}
