import { Inject, Injectable } from '@nestjs/common';
import {
    ASAAS_GATEWAY,
    type AsaasMethod,
    type IAsaasGateway,
} from '@/domain/asaas/asaas-gateway.port.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
    type TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    COMPANY_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';

export type PayLinkState = 'READY' | 'CHOOSE' | 'PAID' | 'CANCELLED' | 'UNAVAILABLE';

export interface PayLinkView {
    state: PayLinkState;
    companyName?: string;
    description?: string;
    amount?: string;
    dueDate?: string;
    methods?: AsaasMethod[];
    url?: string;
}

/** Página pública do link de pagamento: só o token abre; nada interno é devolvido. */
@Injectable()
export class PayLinkService {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository,
    ) {}

    async resolve(token: string): Promise<PayLinkView> {
        const charge = await this.active(token);
        if (!charge) return { state: 'UNAVAILABLE' };
        if (charge.status === 'RECEIVED' || charge.status === 'CONFIRMED') return { state: 'PAID' };
        if (charge.status === 'CANCELLED') return { state: 'CANCELLED' };
        if (charge.billingType || charge.methods.length === 1)
            return { state: 'READY', url: charge.invoiceUrl };
        const [company, view] = await Promise.all([
            this.companies.findById(charge.companyId),
            this.titles.find(charge.companyId, charge.titleId),
        ]);
        return {
            state: 'CHOOSE',
            companyName: company?.name,
            description: view?.title.description,
            amount: charge.amount.toFixed(2),
            dueDate: view?.title.expirationDate.toISOString().slice(0, 10),
            methods: charge.methods,
        };
    }

    /**
     * Fixa o meio escolhido pelo cliente e devolve o link de pagamento.
     * @throws DomainError CHARGE_NOT_POSSIBLE se o meio não é aceito ou a cobrança não está aberta
     */
    async choose(token: string, method: AsaasMethod): Promise<{ url: string }> {
        const charge = await this.active(token);
        if (!charge || !['PENDING', 'OVERDUE'].includes(charge.status))
            throw new DomainError(ErrorCode.CHARGE_NOT_POSSIBLE, 'Link de pagamento indisponível.');
        if (!charge.methods.includes(method))
            throw new DomainError(
                ErrorCode.CHARGE_NOT_POSSIBLE,
                'Este meio de pagamento não está disponível.',
            );
        try {
            const updated = await this.gateway.updatePayment(
                await this.integrations.credentials(charge.companyId),
                charge.asaasPaymentId,
                { billingType: method },
            );
            await this.charges.update(charge.id, {
                billingType: method,
                invoiceUrl: updated.invoiceUrl,
            });
            return { url: updated.invoiceUrl };
        } catch {
            // Se o Asaas não troca o meio, a página dele mostra os meios da conta.
            return { url: charge.invoiceUrl };
        }
    }

    private async active(token: string): Promise<TitleChargeRecord | null> {
        const charge = await this.charges.findByToken(token);
        if (!charge) return null;
        const company = await this.companies.findById(charge.companyId);
        return company?.isActive ? charge : null;
    }
}
