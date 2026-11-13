import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import type { Env } from '@/config/env.schema.js';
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
    type TitleChargeRecord,
} from '@/domain/asaas/title-charge.repository.interface.js';
import type { IClock } from '@/domain/clock.js';
import type { TitleEntity } from '@/domain/entities/title.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { IPartyRepository } from '@/domain/repositories/party.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    BILLING_ACCOUNT_REPOSITORY,
    PARTY_REPOSITORY,
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';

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

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const failure = () =>
    new DomainError(ErrorCode.ASAAS_REQUEST_FAILED, 'Não foi possível falar com o Asaas agora.');
const notPossible = (message: string) => new DomainError(ErrorCode.CHARGE_NOT_POSSIBLE, message);

/** Cobrança de um título a receber no Asaas da empresa: criar, atualizar, cancelar e reemitir. */
@Injectable()
export class ChargeService {
    constructor(
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        private readonly integrations: AsaasIntegrationService,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PARTY_REPOSITORY) private readonly parties: IPartyRepository,
        @Inject(CLOCK) private readonly clock: IClock,
        private readonly config: ConfigService<Env, true>,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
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
        const { integration, credentials, title } = await this.prepare(companyId, titleId);
        const methods = input.methods ?? existing?.methods ?? integration.methods;
        if (methods.length === 0 || methods.some(method => !integration.methods.includes(method)))
            throw notPossible('Escolha meios de pagamento que a integração aceita.');
        const payment = await this.issue(integration, credentials, title, methods);
        const saved = existing
            ? await this.charges.update(
                  existing.id,
                  this.fields(integration, payment, methods, title),
              )
            : await this.charges.create({
                  companyId,
                  titleId,
                  publicToken: randomBytes(32).toString('base64url'),
                  ...this.fields(integration, payment, methods, title),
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
            throw failure();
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
        const { integration, credentials, title } = await this.prepare(companyId, titleId);
        try {
            await this.gateway.cancelPayment(credentials, existing.asaasPaymentId);
        } catch (error) {
            // Só segue se o Asaas já não conhece a cobrança antiga; senão ela ficaria pagável sem dono.
            if ((error as { status?: number }).status !== 404) {
                await this.charges.update(existing.id, { lastError: this.reason(error) });
                throw failure();
            }
        }
        const payment = await this.issue(integration, credentials, title, existing.methods);
        return this.view(
            await this.charges.update(existing.id, {
                ...this.fields(integration, payment, existing.methods, title),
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
                { dueDate: this.dueDate(view.title) },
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

    private async prepare(companyId: string, titleId: string) {
        const integration = await this.integrations.find(companyId);
        if (!integration)
            throw new DomainError(ErrorCode.ASAAS_NOT_CONNECTED, 'Asaas não conectado.');
        const view = await this.titles.find(companyId, titleId);
        if (!view) throw new DomainError(ErrorCode.TITLE_NOT_FOUND, 'Título não encontrado');
        const { title } = view;
        if (title.type !== 'INCOME') throw notPossible('Só contas a receber geram cobrança.');
        if (title.isOpening) throw notPossible('Títulos de implantação não geram cobrança.');
        if (title.status !== 'OPEN') throw notPossible('O título não está em aberto.');
        await this.assertSamePlan(integration, title);
        return { integration, credentials: await this.integrations.credentials(companyId), title };
    }

    /** A conta do Asaas e o histórico padrão do título precisam ser do mesmo plano de contas. */
    private async assertSamePlan(integration: AsaasIntegrationRecord, title: TitleEntity) {
        const [preset, [cash]] = await Promise.all([
            this.presets.findById(title.companyId, title.presetId),
            this.accounts.findRefsByIds(title.companyId, [integration.cashAccountId]),
        ]);
        if (preset && cash && preset.preset.billingPlanId !== cash.billingPlanId)
            throw notPossible(
                'A conta do Asaas é de outro plano de contas que o histórico padrão deste título.',
            );
    }

    private async issue(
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
                value: title.remainingAmount / 100,
                dueDate: this.dueDate(title),
                description: title.description.slice(0, 500),
                externalReference: title.id,
            });
        } catch (error) {
            if (error instanceof DomainError) throw error;
            throw failure();
        }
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
        if (!found) throw notPossible('Contraparte do título não encontrada.');
        const { party } = found;
        if (![11, 14].includes(party.document.length))
            throw notPossible('A contraparte precisa de um CPF ou CNPJ válido.');
        const { id } = await this.gateway.createCustomer(credentials, {
            name: party.name,
            document: party.document,
            email: party.email,
            phone: party.phone,
            externalReference: party.id,
        });
        return id;
    }

    private dueDate(title: TitleEntity): string {
        const today = this.clock.today();
        return isoDay(title.expirationDate < today ? today : title.expirationDate);
    }

    private fields(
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
            amount: title.remainingAmount / 100,
            invoiceUrl: payment.invoiceUrl,
            outdated: false,
            lastError: null,
        };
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
