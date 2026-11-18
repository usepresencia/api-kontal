import { Inject, Injectable } from '@nestjs/common';
import { CreateBillingAccountService } from '@/application/billing/create-billing-account.service.js';
import { UpdatePresetService } from '@/application/ledger/presets/update-preset.service.js';
import {
    PENDING_SETTLEMENT_REPOSITORY,
    type IPendingSettlementRepository,
    type PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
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

/** Erro de pendência inexistente ou já encerrada. */
export const pendingNotFound = () =>
    new DomainError(ErrorCode.CHARGE_NOT_FOUND, 'Pendência não encontrada.');
const invalidAccount = (message: string) =>
    new DomainError(ErrorCode.ASAAS_ACCOUNT_INVALID, message);

interface Loaded {
    pending: PendingSettlementRecord;
    role: PresetRole;
    preset: PresetView;
    planPresets: PresetView[];
    rawAccounts: Awaited<ReturnType<IBillingAccountRepository['listByPlan']>>;
    suggestions: RoleSuggestions;
}

/** Papel corrigido e históricos padrão que passaram a ter a conta ligada. */
export interface RoleFix {
    role: PresetRole;
    presetIds: Set<string>;
}

/** Descobre e aplica a conta que falta a um papel do histórico padrão. */
@Injectable()
export class PendingRoleResolver {
    constructor(
        @Inject(PENDING_SETTLEMENT_REPOSITORY)
        private readonly pendings: IPendingSettlementRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        @Inject(BILLING_ACCOUNT_REPOSITORY) private readonly accounts: IBillingAccountRepository,
        private readonly createAccount: CreateBillingAccountService,
        private readonly updatePreset: UpdatePresetService,
    ) {}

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
     * Liga a conta escolhida ao papel faltante no histórico da pendência ou em todos do plano.
     * @throws DomainError CHARGE_NOT_FOUND, CHARGE_NOT_POSSIBLE, ASAAS_ACCOUNT_INVALID
     */
    async apply(
        companyId: string,
        id: string,
        action: ResolveAction,
        scope: ResolveScope,
    ): Promise<RoleFix> {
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
        return { role: loaded.role, presetIds: new Set(targets.map(item => item.preset.id)) };
    }

    /** Indica se nenhuma candidata tem nome compatível com o papel, o que permite criar a conta padrão. */
    private canCreateDefault(loaded: Loaded): boolean {
        return (
            !!DEFAULT_ACCOUNT_NAME[loaded.role] &&
            loaded.suggestions.candidates.every(candidate => candidate.score === 0)
        );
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

    private async load(companyId: string, id: string): Promise<Loaded> {
        const pending = await this.pendings.findById(companyId, id);
        if (!pending || pending.status !== 'OPEN') throw pendingNotFound();
        const role = pending.missingRole as PresetRole | null;
        if (pending.reason !== 'MISSING_ROLE' || !role || !PRESET_ROLES.includes(role))
            throw new DomainError(
                ErrorCode.CHARGE_NOT_POSSIBLE,
                'Esta pendência não é de conta faltante no histórico padrão.',
            );
        const title = await this.titles.find(companyId, pending.titleId);
        const preset = title && (await this.presets.findById(companyId, title.title.presetId));
        if (!preset) throw pendingNotFound();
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
        return { pending, role, preset, planPresets: planPresets.items, rawAccounts, suggestions };
    }
}
