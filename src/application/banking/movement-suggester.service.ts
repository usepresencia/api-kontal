import { Inject, Injectable } from '@nestjs/common';
import type {
    PresetSuggestion,
    MovementSuggestions,
} from '@/domain/banking/movement-suggestions.js';
import {
    MOVEMENT_MATCH_REPOSITORY,
    type IMovementMatchRepository,
} from '@/domain/banking/movement-match.repository.interface.js';
import type { BankConnectionRef, BankTitleType } from '@/domain/banking/bank-movement.js';
import type { Cents } from '@/domain/money.js';

/** Quantas sugestões de cada tipo o dono vê. */
const LIMIT = 5;

/** Palavras que marcam uma conta como de banco ou de caixa, para sugeri-la primeiro. */
const BANK_WORDS = /banco|caixa|conta|aplica[cç][aã]o|investimento|carteira/i;

/** O que a sugestão precisa saber: a empresa, a contraparte, o valor e o tipo; `transferFor` pede contas de transferência. */
export interface SuggestionQuery {
    companyId: string;
    document: string | null;
    amount: Cents;
    type: BankTitleType;
    transferFor?: BankConnectionRef;
}

/** Monta as sugestões que acompanham uma movimentação pendente: títulos do pagador e históricos. */
@Injectable()
export class MovementSuggester {
    constructor(
        @Inject(MOVEMENT_MATCH_REPOSITORY) private readonly match: IMovementMatchRepository,
    ) {}

    /**
     * Sugere os títulos abertos do pagador, os de saldo mais próximo do valor primeiro, e os
     * históricos: os que a contraparte já usa e depois os mais usados do tipo na empresa.
     */
    async suggest(query: SuggestionQuery): Promise<MovementSuggestions> {
        const { companyId, document, amount, type, transferFor } = query;
        if (transferFor)
            return {
                titles: [],
                presets: [],
                accounts: await this.suggestAccounts(companyId, transferFor),
            };
        const party = document ? await this.match.findParty(companyId, document, type) : null;
        const open =
            party && document
                ? await this.match.openTitlesByDocument(companyId, document, type)
                : [];
        const used = party ? await this.match.presetsUsedBy(companyId, party.id, type) : [];
        const company = await this.match.activePresets(companyId, type);
        const titles = [...open]
            .sort(
                (a, b) =>
                    Math.abs(a.remaining - amount) - Math.abs(b.remaining - amount) ||
                    a.expirationDate.getTime() - b.expirationDate.getTime(),
            )
            .slice(0, LIMIT)
            .map(title => ({
                id: title.id,
                description: title.description,
                remaining: title.remaining,
                expirationDate: title.expirationDate.toISOString().slice(0, 10),
            }));
        const usedIds = new Set(used.map(preset => preset.id));
        const presets: PresetSuggestion[] = [
            ...used.map(preset => ({ ...preset, usedByPayer: true })),
            ...company
                .filter(preset => !usedIds.has(preset.id))
                .map(preset => ({ ...preset, usedByPayer: false })),
        ].slice(0, LIMIT);
        return { titles, presets, accounts: [] };
    }

    /** Contas de ativo para o outro lado da transferência: as de banco ou caixa primeiro, depois por código. */
    private async suggestAccounts(companyId: string, connection: BankConnectionRef) {
        const accounts = await this.match.transferAccounts(companyId, connection.cashAccountId);
        return [...accounts]
            .sort(
                (a, b) =>
                    Number(BANK_WORDS.test(b.name)) - Number(BANK_WORDS.test(a.name)) ||
                    a.code.localeCompare(b.code, 'pt-BR', { numeric: true }),
            )
            .slice(0, LIMIT);
    }
}
