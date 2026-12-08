import { Inject, Injectable } from '@nestjs/common';
import { BankTransferJournaler } from '@/application/banking/bank-transfer-journaler.service.js';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import type { BankConnectionRef, BankMovementRecord } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';

/** Diferença máxima, em dias, entre as datas das duas pontas da mesma transferência. */
const WINDOW_DAYS = 2;
const DAY_MS = 86_400_000;

export type TransferMatch =
    | { status: 'MATCHED'; journalId: string; counterpartId: string }
    | { status: 'AMBIGUOUS' }
    | { status: 'NONE' }
    | { status: 'DUPLICATE' };

/** Acha a ponta oposta de uma transferência entre dois bancos da mesma empresa e a lança uma vez. */
@Injectable()
export class TransferMatcher {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        private readonly journaler: BankTransferJournaler,
    ) {}

    /**
     * Casa a movimentação recebida (`RECEIVED`) com a única ponta oposta pendente de outra conexão:
     * valor exato e até 2 dias de diferença. Lança D caixa de entrada / C caixa de saída e marca as
     * duas pontas `JOURNALED` com o mesmo lançamento. Sem candidato devolve `NONE`; com mais de um,
     * `AMBIGUOUS`; se outra execução pegou uma das pontas antes, `NONE` (candidata) ou `DUPLICATE`
     * (a própria). Falha do razão devolve a candidata a `PENDING` e a própria a `RECEIVED`, e
     * relança.
     */
    async match(connection: BankConnectionRef, record: BankMovementRecord): Promise<TransferMatch> {
        const candidates = await this.movements.listOpenTransferCandidates(
            record.companyId,
            connection.id,
            {
                direction: record.direction === 'IN' ? 'OUT' : 'IN',
                amount: record.amount,
                from: shiftDays(record.occurredAt, -WINDOW_DAYS),
                to: shiftDays(record.occurredAt, WINDOW_DAYS),
            },
        );
        if (candidates.length === 0) return { status: 'NONE' };
        if (candidates.length > 1) return { status: 'AMBIGUOUS' };
        const other = candidates[0];
        const otherConnection = await this.integrations.findById(other.connectionId);
        if (!otherConnection) return { status: 'NONE' };
        return this.journalPair(
            connection.cashAccountId,
            otherConnection.cashAccountId,
            record,
            other,
        );
    }

    /** Reserva as duas pontas, lança uma vez e grava o lançamento em ambas. */
    private async journalPair(
        ownCash: string,
        otherCash: string,
        record: BankMovementRecord,
        other: BankMovementRecord,
    ): Promise<TransferMatch> {
        const takenOther = await this.movements.resolve(other.id, 'PENDING', {
            status: 'JOURNALED',
            transferAccountId: ownCash,
        });
        if (!takenOther) return { status: 'NONE' };
        const takenOwn = await this.movements.resolve(record.id, 'RECEIVED', {
            status: 'JOURNALED',
            transferAccountId: otherCash,
        });
        if (!takenOwn) {
            await this.releaseCandidate(other);
            return { status: 'DUPLICATE' };
        }
        const outgoing = record.direction === 'OUT' ? record : other;
        const [debitAccountId, creditAccountId] =
            record.direction === 'OUT' ? [otherCash, ownCash] : [ownCash, otherCash];
        try {
            const { journalId } = await this.journaler.journal({
                companyId: record.companyId,
                referenceId: outgoing.id,
                date: outgoing.occurredAt,
                amount: record.amount,
                description: outgoing.description.trim() || 'Transferência entre bancos',
                debitAccountId,
                creditAccountId,
            });
            for (const row of [record, other])
                await this.movements.resolve(row.id, 'JOURNALED', {
                    status: 'JOURNALED',
                    journalId,
                });
            return { status: 'MATCHED', journalId, counterpartId: other.id };
        } catch (error) {
            await this.releaseCandidate(other);
            await this.movements.resolve(record.id, 'JOURNALED', {
                status: 'RECEIVED',
                transferAccountId: null,
                journalId: null,
            });
            throw error;
        }
    }

    /** Devolve a candidata à pendência com o motivo que ela tinha. */
    private async releaseCandidate(other: BankMovementRecord): Promise<void> {
        await this.movements.resolve(other.id, 'JOURNALED', {
            status: 'PENDING',
            transferAccountId: null,
            journalId: null,
            pendingReason: other.pendingReason,
        });
    }
}

function shiftDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * DAY_MS);
}
