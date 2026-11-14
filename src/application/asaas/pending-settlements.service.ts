import { Inject, Injectable } from '@nestjs/common';
import { CreateBillingAccountService } from '@/application/billing/create-billing-account.service.js';
import { UpdatePresetService } from '@/application/ledger/presets/update-preset.service.js';
import { ASAAS_GATEWAY, type IAsaasGateway } from '@/domain/asaas/asaas-gateway.port.js';
import { isPaid } from '@/domain/asaas/asaas-payment-state.js';
import {
    PENDING_SETTLEMENT_REPOSITORY,
    type IPendingSettlementRepository,
    type PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import {
    TITLE_CHARGE_REPOSITORY,
    type ITitleChargeRepository,
} from '@/domain/asaas/title-charge.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { PRESET_ROLE_NATURE, PRESET_ROLES, type PresetRole } from '@/domain/ledger/preset-roles.js';
import type { IBillingAccountRepository } from '@/domain/repositories/billing-account.repository.interface.js';
import type {
    IPresetRepository,
    PresetView,
} from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    BILLING_ACCOUNT_REPOSITORY,
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { AutoSettlementService } from './auto-settlement.service.js';
import {
    suggestRoleAccounts,
    type PlanAccount,
    type RoleSuggestions,
} from './preset-role-suggestions.js';

export type ResolveAction = { type: 'LINK'; accountId: string } | { type: 'CREATE_DEFAULT' };
export type ResolveScope = 'PRESET' | 'PLAN';

const DEFAULT_ACCOUNT_NAME: Partial<Record<PresetRole, string>> = {
    interestIncome: 'Juros recebidos',
    discountGranted: 'Descontos concedidos',
};

const notFound = () => new DomainError(ErrorCode.CHARGE_NOT_FOUND, 'Pendência não encontrada.');
const invalidAccount = (message: string) =>
    new DomainError(ErrorCode.ASAAS_ACCOUNT_INVALID, message);

interface Loaded {
    pending: PendingSettlementRecord;
    role: PresetRole;
    preset: PresetView;
    planPresets: PresetView[];
    accounts: PlanAccount[];
    rawAccounts: Awaited<ReturnType<IBillingAccountRepository['listByPlan']>>;
    suggestions: RoleSuggestions;
}

/** Pendências de baixa do Asaas e a correção do histórico padrão que as destrava. */
@Injectable()
export class PendingSettlementsService {
    constructor(
        @Inject(PENDING_SETTLEMENT_REPOSITORY)
        private readonly pendings: IPendingSettlementRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
        private readonly createAccount: CreateBillingAccountService,
        private readonly updatePreset: UpdatePresetService,
        @Inject(TITLE_CHARGE_REPOSITORY) private readonly charges: ITitleChargeRepository,
        @Inject(ASAAS_GATEWAY) private readonly gateway: IAsaasGateway,
        private readonly integrations: AsaasIntegrationService,
        private readonly settlement: AutoSettlementService,
    ) {}

    async list(companyId: string) {
        const rows = await this.pendings.listOpen(companyId);
        const items = [];
        for (const pending of rows) {
            const view = await this.titles.find(companyId, pending.titleId);
            if (!view) continue;
            const preset = await this.presets.findById(companyId, view.title.presetId);
            const { principal, interest, fine, discount } = pending.payload;
            items.push({
                id: pending.id,
                titleId: pending.titleId,
                titleDescription: view.title.description,
                presetId: view.title.presetId,
                presetName: preset?.preset.name ?? null,
                reason: pending.reason,
                missingRole: pending.missingRole,
                message: pending.payload.message,
                amount: ((principal + interest + fine - discount) / 100).toFixed(2),
                createdAt: pending.createdAt.toISOString(),
            });
        }
        return items;
    }

    /** Opções de correção do papel faltante: vínculo copiado, contas candidatas e conta padrão. */
    async options(companyId: string, id: string) {
        const loaded = await this.load(companyId, id);
        return {
            id,
            role: loaded.role,
            presetId: loaded.preset.preset.id,
            presetName: loaded.preset.preset.name,
            copiedFrom: loaded.suggestions.copiedFrom,
            candidates: loaded.suggestions.candidates,
            canCreateDefault: this.canCreateDefault(loaded),
        };
    }

    /**
     * Liga uma conta ao papel faltante e reprocessa as baixas pendentes dos históricos corrigidos.
     * @throws DomainError CHARGE_NOT_FOUND, CHARGE_NOT_POSSIBLE, ASAAS_ACCOUNT_INVALID
     */
    async resolve(
        companyId: string,
        userId: string,
        id: string,
        action: ResolveAction,
        scope: ResolveScope,
    ): Promise<{ settled: number; stillPending: number }> {
        const loaded = await this.load(companyId, id);
        const accountId = await this.accountFor(companyId, loaded, action);
        const targets =
            scope === 'PLAN'
                ? loaded.planPresets.filter(item => item.preset.accounts[loaded.role] === null)
                : [loaded.preset];
        for (const { preset } of targets)
            await this.updatePreset.execute(companyId, preset.id, {
                name: preset.name,
                description: preset.description,
                isActive: preset.isActive,
                accounts: { ...preset.accounts, [loaded.role]: accountId },
            });
        return this.reprocess(
            companyId,
            userId,
            new Set(targets.map(item => item.preset.id)),
            loaded.role,
        );
    }

    /** Só se oferece criar a conta padrão quando nenhuma candidata tem nome compatível com o papel. */
    private canCreateDefault(loaded: Loaded): boolean {
        return (
            !!DEFAULT_ACCOUNT_NAME[loaded.role] &&
            loaded.suggestions.candidates.every(candidate => candidate.score === 0)
        );
    }

    /** O dono dá por encerrada uma pendência que não tem correção; fica registrado quem foi. */
    async dismiss(companyId: string, userId: string, id: string): Promise<void> {
        const pending = await this.open(companyId, id);
        await this.pendings.resolveById(pending.id, userId);
    }

    /** Tenta a baixa de novo com os dados atuais do Asaas (por exemplo, depois de reabrir o período). */
    async retry(
        companyId: string,
        userId: string,
        id: string,
    ): Promise<{ settled: number; stillPending: number }> {
        const pending = await this.open(companyId, id);
        const charge = await this.charges.findById(pending.chargeId);
        if (!charge) throw notFound();
        const payment = await this.gateway.getPayment(
            await this.integrations.credentials(companyId),
            charge.asaasPaymentId,
        );
        if (!isPaid(payment)) return { settled: 0, stillPending: 1 };
        const result = await this.settlement.settle(charge.id, payment, userId);
        return result.result === 'PENDING'
            ? { settled: 0, stillPending: 1 }
            : { settled: 1, stillPending: 0 };
    }

    private async open(companyId: string, id: string): Promise<PendingSettlementRecord> {
        const pending = await this.pendings.findById(companyId, id);
        if (!pending || pending.status !== 'OPEN') throw notFound();
        return pending;
    }

    private async accountFor(
        companyId: string,
        loaded: Loaded,
        action: ResolveAction,
    ): Promise<string> {
        if (action.type === 'LINK') {
            if (!loaded.suggestions.candidates.some(item => item.accountId === action.accountId))
                throw invalidAccount('Essa conta não serve para este papel no histórico padrão.');
            return action.accountId;
        }
        const name = DEFAULT_ACCOUNT_NAME[loaded.role];
        if (!this.canCreateDefault(loaded) || !name)
            throw invalidAccount('Já existe conta com esse fim no plano; escolha uma delas.');
        const nature = PRESET_ROLE_NATURE[loaded.role];
        const root = loaded.rawAccounts
            .map(item => item.account)
            .filter(
                account =>
                    account.isActive &&
                    account.accountType === 'SYNTHETIC' &&
                    account.nature === nature &&
                    account.parentId === null,
            )
            .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }))[0];
        if (!root)
            throw invalidAccount('O plano não tem um grupo de contas para criar a conta padrão.');
        const created = await this.createAccount.execute(companyId, {
            billingPlanId: loaded.preset.preset.billingPlanId,
            parentId: root.id,
            name,
            accountType: 'ANALYTIC',
            nature,
        });
        return created.account.id;
    }

    private async reprocess(
        companyId: string,
        userId: string,
        presetIds: Set<string>,
        role: PresetRole,
    ): Promise<{ settled: number; stillPending: number }> {
        let settled = 0;
        let stillPending = 0;
        for (const pending of await this.pendings.listOpen(companyId)) {
            if (pending.reason !== 'MISSING_ROLE' || pending.missingRole !== role) continue;
            const view = await this.titles.find(companyId, pending.titleId);
            if (!view || !presetIds.has(view.title.presetId)) continue;
            const charge = await this.charges.findById(pending.chargeId);
            if (!charge) continue;
            const payment = await this.gateway.getPayment(
                await this.integrations.credentials(companyId),
                charge.asaasPaymentId,
            );
            if (!isPaid(payment)) continue;
            const result = await this.settlement.settle(charge.id, payment, userId);
            if (result.result === 'PENDING') stillPending++;
            else settled++;
        }
        return { settled, stillPending };
    }

    private async load(companyId: string, id: string): Promise<Loaded> {
        const pending = await this.pendings.findById(companyId, id);
        if (!pending || pending.status !== 'OPEN') throw notFound();
        const role = pending.missingRole as PresetRole | null;
        if (pending.reason !== 'MISSING_ROLE' || !role || !PRESET_ROLES.includes(role))
            throw new DomainError(
                ErrorCode.CHARGE_NOT_POSSIBLE,
                'Esta pendência não é de conta faltante no histórico padrão.',
            );
        const title = await this.titles.find(companyId, pending.titleId);
        const preset = title && (await this.presets.findById(companyId, title.title.presetId));
        if (!preset) throw notFound();
        const [planPresets, rawAccounts] = await Promise.all([
            this.presets.list(
                companyId,
                { billingPlanId: preset.preset.billingPlanId },
                { page: 1, pageSize: 100 },
            ),
            this.accounts.listByPlan(companyId, preset.preset.billingPlanId),
        ]);
        const accounts: PlanAccount[] = rawAccounts.map(({ account }) => ({
            id: account.id,
            name: account.name,
            code: account.code,
            accountType: account.accountType,
            nature: account.nature,
            isActive: account.isActive,
        }));
        const suggestions = suggestRoleAccounts({
            role,
            accounts,
            otherPresets: planPresets.items
                .filter(item => item.preset.id !== preset.preset.id)
                .map(item => ({
                    id: item.preset.id,
                    name: item.preset.name,
                    accountId: item.preset.accounts[role],
                })),
        });
        return {
            pending,
            role,
            preset,
            planPresets: planPresets.items,
            accounts,
            rawAccounts,
            suggestions,
        };
    }
}
