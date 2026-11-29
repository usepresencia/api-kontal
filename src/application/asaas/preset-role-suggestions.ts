import { PRESET_ROLE_NATURE, type PresetRole } from '@/domain/ledger/preset-roles.js';

export interface PlanAccount {
    id: string;
    name: string;
    code: string;
    accountType: string;
    nature: string;
    isActive: boolean;
}

export interface RoleCandidate {
    accountId: string;
    name: string;
    code: string;
    score: number;
}

export interface RoleSuggestions {
    /** Outro histórico padrão do plano que já usa uma conta válida para o papel. */
    copiedFrom: { presetId: string; presetName: string; accountId: string } | null;
    candidates: RoleCandidate[];
}

const KEYWORDS: Partial<Record<PresetRole, string[]>> = {
    interestIncome: ['juro', 'multa', 'mora'],
    discountGranted: ['desconto'],
};

const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Contas do plano que servem ao papel (analítica, ativa, natureza certa), as mais prováveis primeiro. */
export function suggestRoleAccounts(input: {
    role: PresetRole;
    accounts: PlanAccount[];
    otherPresets: Array<{ id: string; name: string; accountId: string | null }>;
}): RoleSuggestions {
    const keywords = KEYWORDS[input.role] ?? [];
    const candidates = input.accounts
        .filter(
            account =>
                account.isActive &&
                account.accountType === 'ANALYTIC' &&
                account.nature === PRESET_ROLE_NATURE[input.role],
        )
        .map(account => ({
            accountId: account.id,
            name: account.name,
            code: account.code,
            score: keywords.some(word => normalize(account.name).includes(word)) ? 2 : 0,
        }))
        .sort(
            (a, b) => b.score - a.score || a.code.localeCompare(b.code, 'pt-BR', { numeric: true }),
        );
    const valid = new Set(candidates.map(candidate => candidate.accountId));
    const source = input.otherPresets.find(
        preset => preset.accountId !== null && valid.has(preset.accountId),
    );
    return {
        copiedFrom: source
            ? { presetId: source.id, presetName: source.name, accountId: source.accountId! }
            : null,
        candidates,
    };
}
