import { Inject, Injectable } from '@nestjs/common';
import type { PresetRole } from '@/domain/ledger/preset-roles.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import { PRESET_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

export interface PresetReadiness {
    presetId: string;
    name: string;
    missingRoles: PresetRole[];
}

/** Papéis que o Asaas pode exigir: juros e multa de atraso caem em juros recebidos. */
const ASAAS_ROLES: PresetRole[] = ['interestIncome'];

/** Aponta os históricos padrão em uso que travariam a baixa de um pagamento com encargos. */
@Injectable()
export class PresetReadinessService {
    constructor(@Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository) {}

    async check(companyId: string): Promise<PresetReadiness[]> {
        const { items } = await this.presets.list(
            companyId,
            { isActive: true },
            { page: 1, pageSize: 100 },
        );
        const result: PresetReadiness[] = [];
        for (const { preset } of items) {
            const missing = ASAAS_ROLES.filter(role => preset.accounts[role] === null);
            if (missing.length && preset.isActive && (await this.presets.isInUse(preset.id)))
                result.push({ presetId: preset.id, name: preset.name, missingRoles: missing });
        }
        return result;
    }
}
