import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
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
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { TITLE_READ_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { AsaasPaymentIssuer } from './asaas-payment-issuer.service.js';
import { ChargePreparer } from './charge-preparer.service.js';
import { asaasFailure, notPossible } from './charge.errors.js';

export interface ChargeView {
    id: string;
    titleId: string;
    status: TitleChargeRecord['status'];
    methods: AsaasMethod[];
    billingType: AsaasMethod | null;
    /** Valor cobrado, em texto com 2 casas. */
    amount: string;
    link: string;
    outdated: boolean;
    lastError: string | null;
}

/** Cobrança de um título a receber no Asaas da empresa: criar, atualizar, cancelar e reemitir. */
@Injectable()
export class ChargeService {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        private readonly config: ConfigService<Env, true>,
        private readonly preparer: ChargePreparer,
        private readonly issuer: AsaasPaymentIssuer,
    ) {}

    /**
     * Cria a cobrança do título; se já houver uma ativa, devolve a existente.
     * @throws DomainError ASAAS_NOT_CONNECTED, CHARGE_NOT_POSSIBLE, ASAAS_REQUEST_FAILED, TITLE_NOT_FOUND
     */
    async create(
        companyId: string,
        titleId: string,
        input: { methods?: AsaasMethod[] } = {},
    ): Promise<ChargeView> {
        const existing = await this.charges.findByTitle(companyId, titleId);
        if (existing && existing.status !== 'CANCELLED') return this.view(existing);
        const { integration, credentials, title } = await this.preparer.prepare(companyId, titleId);
        const methods = input.methods ?? existing?.methods ?? integration.methods;
        if (methods.length === 0 || methods.some(method => !integration.methods.includes(method)))
            throw notPossible('Escolha meios de pagamento que a integração aceita.');
        const payment = await this.issuer.issue(integration, credentials, title, methods);
        const saved = existing
            ? await this.charges.update(
                  existing.id,
                  this.issuer.fields(integration, payment, methods, title),
              )
            : await this.charges.create({
                  companyId,
                  titleId,
                  publicToken: randomBytes(32).toString('base64url'),
                  ...this.issuer.fields(integration, payment, methods, title),
              });
        return this.view(saved);
    }

    /** Cancela a cobrança no Asaas. @throws DomainError ASAAS_REQUEST_FAILED */
    async cancel(companyId: string, titleId: string): Promise<void> {
        const charge = await this.charges.findByTitle(companyId, titleId);
        if (!charge || (charge.status !== 'PENDING' && charge.status !== 'OVERDUE')) return;
        const credentials = await this.integrations.credentials(companyId);
        try {
            await this.gateway.cancelPayment(credentials, charge.asaasPaymentId);
        } catch (error) {
            await this.charges.update(charge.id, { lastError: this.reason(error) });
            throw asaasFailure();
        }
        await this.charges.update(charge.id, { status: 'CANCELLED', lastError: null });
    }

    /** Cancela a cobrança atual e emite outra com o saldo, mantendo o mesmo link público. */
    async reissue(companyId: string, titleId: string): Promise<ChargeView> {
        const existing = await this.charges.findByTitle(companyId, titleId);
        if (!existing)
            throw new DomainError(ErrorCode.CHARGE_NOT_FOUND, 'Cobrança não encontrada.');
        if (existing.status !== 'PENDING' && existing.status !== 'OVERDUE')
            return this.view(existing);
        const { integration, credentials, title } = await this.preparer.prepare(companyId, titleId);
        try {
            await this.gateway.cancelPayment(credentials, existing.asaasPaymentId);
        } catch (error) {
            if ((error as { status?: number }).status !== 404) {
                await this.charges.update(existing.id, { lastError: this.reason(error) });
                throw asaasFailure();
            }
        }
        const payment = await this.issuer.issue(integration, credentials, title, existing.methods);
        return this.view(
            await this.charges.update(existing.id, {
                ...this.issuer.fields(integration, payment, existing.methods, title),
                settledEntryId: null,
                paidMethod: null,
            }),
        );
    }

    /** Leva o vencimento do título à cobrança; se o Asaas recusar, marca como desatualizada. */
    async syncTitle(companyId: string, titleId: string): Promise<void> {
        const charge = await this.charges.findByTitle(companyId, titleId);
        if (!charge || (charge.status !== 'PENDING' && charge.status !== 'OVERDUE')) return;
        const view = await this.titles.find(companyId, titleId);
        if (!view) return;
        try {
            await this.gateway.updatePayment(
                await this.integrations.credentials(companyId),
                charge.asaasPaymentId,
                { dueDate: this.issuer.dueDate(view.title) },
            );
            await this.charges.update(charge.id, { outdated: false, lastError: null });
        } catch (error) {
            await this.charges.update(charge.id, { outdated: true, lastError: this.reason(error) });
        }
    }

    /** Pagamento ativo do título, guardado antes de uma exclusão que apaga a linha da cobrança. */
    async snapshot(companyId: string, titleId: string): Promise<{ asaasPaymentId: string } | null> {
        const charge = await this.charges.findByTitle(companyId, titleId);
        return charge && (charge.status === 'PENDING' || charge.status === 'OVERDUE')
            ? { asaasPaymentId: charge.asaasPaymentId }
            : null;
    }

    /** Cancela no Asaas um pagamento cuja linha de cobrança já não existe. */
    async cancelDetached(companyId: string, asaasPaymentId: string): Promise<void> {
        await this.gateway.cancelPayment(
            await this.integrations.credentials(companyId),
            asaasPaymentId,
        );
    }

    async get(companyId: string, titleId: string): Promise<ChargeView | null> {
        const charge = await this.charges.findByTitle(companyId, titleId);
        return charge ? this.view(charge) : null;
    }

    private view(charge: TitleChargeRecord): ChargeView {
        const base = (this.config.get('KONTAL_WEB_URL', { infer: true }) ?? '').replace(/\/$/, '');
        return {
            id: charge.id,
            titleId: charge.titleId,
            status: charge.status,
            methods: charge.methods,
            billingType: charge.billingType,
            amount: charge.amount.toFixed(2),
            link: `${base}/pagar/${charge.publicToken}`,
            outdated: charge.outdated,
            lastError: charge.lastError,
        };
    }

    private reason(error: unknown): string {
        return (error instanceof Error ? error.message : 'Erro desconhecido').slice(0, 250);
    }
}
