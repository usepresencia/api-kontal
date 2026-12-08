import type { Cents } from '@/domain/money.js';

export const MOVEMENT_MATCH_REPOSITORY = Symbol('IMovementMatchRepository');

/** Título em aberto que pode ser quitado por uma movimentação do banco. */
export interface OpenTitleCandidate {
    id: string;
    /** Saldo em aberto do título. */
    remaining: Cents;
    expirationDate: Date;
    description: string;
}

/** Conta de ativo candidata ao outro lado de uma transferência. */
export interface TransferAccountCandidate {
    id: string;
    name: string;
    code: string;
}

export interface IMovementMatchRepository {
    /** CNPJ da empresa, só dígitos; null se a empresa não existe. */
    companyDocument(companyId: string): Promise<string | null>;
    /**
     * Contas analíticas, ativas e de ativo do plano da conta indicada, sem ela e sem as contas de
     * controle de títulos.
     */
    transferAccounts(
        companyId: string,
        excludeAccountId: string,
    ): Promise<TransferAccountCandidate[]>;
    /**
     * Contraparte da empresa com esse CPF/CNPJ (só dígitos), com o histórico padrão dela. Para
     * `INCOME` só vale cliente ou ambos; para `EXPENSE`, fornecedor ou ambos.
     */
    findParty(
        companyId: string,
        document: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<{ id: string; defaultPresetId: string | null } | null>;
    /** Históricos ativos já usados em títulos desta contraparte do tipo. */
    presetsUsedBy(
        companyId: string,
        partyId: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<Array<{ id: string; name: string }>>;
    /** Históricos ativos usados em títulos do tipo na empresa, os mais usados primeiro. */
    activePresets(
        companyId: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<Array<{ id: string; name: string }>>;
    /** Títulos abertos do tipo pedido cuja contraparte tem esse CPF/CNPJ, com o saldo em aberto. */
    openTitlesByDocument(
        companyId: string,
        document: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<OpenTitleCandidate[]>;
}
