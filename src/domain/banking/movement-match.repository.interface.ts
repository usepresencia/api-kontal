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

export interface IMovementMatchRepository {
    /** Indica se a empresa tem uma contraparte com esse CPF/CNPJ (só dígitos). */
    hasParty(companyId: string, document: string): Promise<boolean>;
    /** Títulos abertos do tipo pedido cuja contraparte tem esse CPF/CNPJ, com o saldo em aberto. */
    openTitlesByDocument(
        companyId: string,
        document: string,
        type: 'INCOME' | 'EXPENSE',
    ): Promise<OpenTitleCandidate[]>;
}
