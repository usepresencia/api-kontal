import { Injectable, Logger } from '@nestjs/common';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import { CreateTitleService } from '@/application/ledger/titles/create-title.service.js';
import { DeleteTitleService } from '@/application/ledger/titles/delete-title.service.js';
import {
    titleTypeOf,
    type BankConnectionRef,
    type BankMovementRecord,
} from '@/domain/banking/bank-movement.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';

const MAX_DESCRIPTION = 255;
const DEFAULT_DESCRIPTION = { IN: 'Recebimento do banco', OUT: 'Pagamento pelo banco' } as const;

/** Cria o título a receber de uma movimentação pelo histórico da contraparte e o baixa no mesmo ato. */
@Injectable()
export class BankTitleCreator {
    private readonly logger = new Logger(BankTitleCreator.name);

    constructor(
        private readonly titles: CreateTitleService,
        private readonly deleteTitle: DeleteTitleService,
        private readonly createEntry: CreateEntryService,
    ) {}

    /**
     * Cria o título (emissão e vencimento na data da movimentação, sem cobrança nem aviso ao
     * cliente) e dá a baixa com o lançamento informado. Se a baixa falha, exclui o título criado
     * e relança o erro, para não deixar título em aberto.
     */
    async createAndSettle(
        connection: BankConnectionRef,
        record: BankMovementRecord,
        party: { id: string; presetId: string },
        method: PaymentMethod,
        entryId: string,
    ): Promise<{ titleId: string }> {
        const view = await this.titles.execute(record.companyId, {
            partyId: party.id,
            presetId: party.presetId,
            type: titleTypeOf(record.direction),
            description:
                record.description.trim().slice(0, MAX_DESCRIPTION) ||
                DEFAULT_DESCRIPTION[record.direction],
            amount: record.amount,
            issueDate: record.occurredAt,
            expirationDate: record.occurredAt,
            charge: { enabled: false },
            notifyParty: false,
        });
        const titleId = view.title.id;
        try {
            await this.createEntry.execute(record.companyId, titleId, {
                billingAccountId: connection.cashAccountId,
                principal: record.amount,
                paidAt: record.occurredAt,
                paymentMethod: method,
                description:
                    record.direction === 'IN'
                        ? 'Recebimento conciliado pelo extrato'
                        : 'Pagamento conciliado pelo extrato',
                source: 'ASAAS',
                entryId,
            });
        } catch (error) {
            await this.deleteTitle.execute(record.companyId, titleId).catch(() => {
                this.logger.warn('Não foi possível excluir o título criado após a baixa recusada.');
            });
            throw error;
        }
        return { titleId };
    }
}
