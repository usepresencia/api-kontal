import { Inject, Injectable } from '@nestjs/common';
import type { AsaasPayment } from '@/domain/asaas/asaas-gateway.port.js';
import type { AsaasSettlement } from '@/domain/asaas/asaas-settlement.js';
import type { TitleChargeRecord } from '@/domain/asaas/title-charge.repository.interface.js';
import type { IPresetRepository } from '@/domain/repositories/preset.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import {
    PRESET_REPOSITORY,
    TITLE_READ_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import type { Blocker } from './settlement-blocker.js';
import { fromReais } from '@/domain/money.js';

/** Diferença aceita entre o total pago e principal mais juros, em centavos (arredondamento). */
const TOLERANCE_CENTS = 1;

/** Confere se o pagamento do Asaas pode ser lançado como baixa do título. */
@Injectable()
export class SettlementChecker {
    constructor(
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        @Inject(PRESET_REPOSITORY) private readonly presets: IPresetRepository,
    ) {}

    /** Devolve o que impede a baixa, ou `null` quando ela pode ser lançada. */
    async check(
        charge: TitleChargeRecord,
        payment: AsaasPayment,
        settlement: AsaasSettlement,
    ): Promise<Blocker | null> {
        const view = await this.titles.find(charge.companyId, charge.titleId);
        if (!view || view.title.status !== 'OPEN')
            return {
                reason: 'TITLE_NOT_OPEN',
                role: null,
                message: 'O título já estava baixado quando o pagamento chegou.',
            };
        if (settlement.principal !== fromReais(charge.amount))
            return {
                reason: 'OTHER',
                role: null,
                message: 'O valor pago é diferente do valor cobrado; confira no Asaas.',
            };
        const expected = settlement.principal + settlement.interest + settlement.fine;
        if (Math.abs(fromReais(payment.value) - expected) > TOLERANCE_CENTS)
            return {
                reason: 'OTHER',
                role: null,
                message: 'O total pago não confere com o valor mais os encargos; confira no Asaas.',
            };
        const found = await this.presets.findById(charge.companyId, view.title.presetId);
        const accounts = found?.preset.accounts;
        if (settlement.interest + settlement.fine > 0 && !accounts?.interestIncome)
            return {
                reason: 'MISSING_ROLE',
                role: 'interestIncome',
                message: 'Falta a conta de juros recebidos no histórico padrão do título.',
            };
        if (settlement.discount > 0 && !accounts?.discountGranted)
            return {
                reason: 'MISSING_ROLE',
                role: 'discountGranted',
                message: 'Falta a conta de descontos concedidos no histórico padrão do título.',
            };
        return null;
    }
}
