import { Inject, Injectable } from '@nestjs/common';
import {
    PENDING_SETTLEMENT_REPOSITORY,
    type IPendingSettlementRepository,
    type PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import {
    PendingRoleResolver,
    pendingNotFound,
    type ResolveAction,
    type ResolveScope,
    type RoleFix,
} from './pending-role-resolver.service.js';
import { PendingSettlementRetrier } from './pending-settlement-retrier.service.js';
import { formatMoney } from '@/domain/money.js';

export type { ResolveAction, ResolveScope };

export interface RetryCounts {
    settled: number;
    stillPending: number;
}

/** Pendências de baixa do Asaas e a correção do histórico padrão que as destrava. */
@Injectable()
export class PendingSettlementsService {
    constructor(
        @Inject(PENDING_SETTLEMENT_REPOSITORY)
        private readonly pendings: IPendingSettlementRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
        private readonly resolver: PendingRoleResolver,
        private readonly retrier: PendingSettlementRetrier,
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
                amount: formatMoney(principal + interest + fine - discount),
                createdAt: pending.createdAt.toISOString(),
            });
        }
        return items;
    }

    /** Opções de correção do papel faltante da pendência. */
    options(companyId: string, id: string) {
        return this.resolver.options(companyId, id);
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
    ): Promise<RetryCounts> {
        const fix = await this.resolver.apply(companyId, id, action, scope);
        return this.reprocess(companyId, userId, fix);
    }

    /** Encerra uma pendência sem correção e registra quem a encerrou. */
    async dismiss(companyId: string, userId: string, id: string): Promise<void> {
        const pending = await this.open(companyId, id);
        await this.pendings.resolveById(pending.id, userId);
    }

    /** Tenta a baixa de novo com os dados atuais do Asaas. */
    async retry(companyId: string, userId: string, id: string): Promise<RetryCounts> {
        const pending = await this.open(companyId, id);
        const outcome = await this.retrier.attempt(companyId, userId, pending);
        if (outcome === 'NO_CHARGE') throw pendingNotFound();
        return outcome === 'SETTLED'
            ? { settled: 1, stillPending: 0 }
            : { settled: 0, stillPending: 1 };
    }

    private async open(companyId: string, id: string): Promise<PendingSettlementRecord> {
        const pending = await this.pendings.findById(companyId, id);
        if (!pending || pending.status !== 'OPEN') throw pendingNotFound();
        return pending;
    }

    private async reprocess(companyId: string, userId: string, fix: RoleFix): Promise<RetryCounts> {
        const counts: RetryCounts = { settled: 0, stillPending: 0 };
        for (const pending of await this.pendings.listOpen(companyId)) {
            if (pending.reason !== 'MISSING_ROLE' || pending.missingRole !== fix.role) continue;
            const view = await this.titles.find(companyId, pending.titleId);
            if (!view || !fix.presetIds.has(view.title.presetId)) continue;
            const outcome = await this.retrier.attempt(companyId, userId, pending);
            if (outcome === 'PENDING') counts.stillPending++;
            else if (outcome === 'SETTLED') counts.settled++;
        }
        return counts;
    }
}
