import { Inject, Injectable } from '@nestjs/common';
import type {
    PresetSuggestion,
    MovementSuggestions,
} from '@/domain/banking/movement-suggestions.js';
import {
    MOVEMENT_MATCH_REPOSITORY,
    type IMovementMatchRepository,
} from '@/domain/banking/movement-match.repository.interface.js';
import type { BankTitleType } from '@/domain/banking/bank-movement.js';
import type { Cents } from '@/domain/money.js';

/** Quantas sugestões de cada tipo o dono vê. */
const LIMIT = 5;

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
    async suggest(
        companyId: string,
        document: string | null,
        amount: Cents,
        type: BankTitleType,
    ): Promise<MovementSuggestions> {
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
        return { titles, presets };
    }
}
