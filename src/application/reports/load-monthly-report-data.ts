import { assertDateRange } from '@/application/reports/assert-date-range.js';
import { resolveReportPlan } from '@/application/reports/resolve-report-plan.js';
import type { IBillingPlanRepository } from '@/domain/repositories/billing-plan.repository.interface.js';
import type { ILedgerTotalsRepository } from '@/domain/repositories/ledger-totals.repository.interface.js';
import type { IReportAccountRepository } from '@/domain/repositories/report-account.repository.interface.js';

/**
 * Plano, contas e movimentos mensais do período para os relatórios por competência (DRE).
 * @throws DomainError DATE_RANGE_INVALID, BILLING_PLAN_REQUIRED, BILLING_PLAN_NOT_FOUND
 */
export async function loadMonthlyReportData(
    repositories: {
        plans: IBillingPlanRepository;
        accounts: IReportAccountRepository;
        totals: ILedgerTotalsRepository;
    },
    companyId: string,
    input: { start: Date; end: Date; billingPlanId?: string },
) {
    assertDateRange(input.start, input.end);
    const planId = await resolveReportPlan(repositories.plans, companyId, input.billingPlanId);
    const [accounts, movements] = await Promise.all([
        repositories.accounts.list(companyId, planId),
        repositories.totals.monthlyMovements(companyId, planId, input.start, input.end),
    ]);
    return { planId, accounts, movements };
}
