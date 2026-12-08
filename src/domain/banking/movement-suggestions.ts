import type { Cents } from '@/domain/money.js';

/** Título aberto do pagador que pode ser o que a movimentação quitou. */
export interface TitleSuggestion {
    id: string;
    description: string;
    remaining: Cents;
    /** Vencimento em `AAAA-MM-DD`. */
    expirationDate: string;
}

/** Histórico padrão que o dono pode escolher para criar um título. */
export interface PresetSuggestion {
    id: string;
    name: string;
    /** O pagador já tem título com este histórico. */
    usedByPayer: boolean;
}

/** Conta de ativo que o dono pode escolher como outro lado de uma transferência. */
export interface AccountSuggestion {
    id: string;
    name: string;
    code: string;
}

/** O que o motor sugere ao dono quando não consegue resolver a movimentação sozinho. */
export interface MovementSuggestions {
    titles: TitleSuggestion[];
    presets: PresetSuggestion[];
    /** Contas de ativo para transferência; vazio fora de transferências. */
    accounts: AccountSuggestion[];
}
