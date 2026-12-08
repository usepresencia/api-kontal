import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BankTitleCreator } from '@/application/banking/bank-title-creator.service.js';
import {
    MovementDecisionReserver,
    notPending,
} from '@/application/banking/movement-decision-reserver.service.js';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import { titleTypeOf, type BankMovementRecord } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { TITLE_READ_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

const reais = (cents: number) => (cents / 100).toFixed(2);

/** Meio de pagamento da baixa: o informado pelo dono ou, na falta, o que o banco trouxe. */
function methodOf(record: BankMovementRecord, options: MovementDecisionOptions): PaymentMethod {
    const method = options.paymentMethod ?? record.method;
    if (!method)
        throw new DomainError(
            ErrorCode.VALIDATION_ERROR,
            'O banco não informou o meio de pagamento; escolha um.',
        );
    return method;
}

/** Decisão do dono sobre uma movimentação pendente. */
export interface MovementDecisionOptions {
    /** Obrigatório quando o banco não informou o meio de pagamento. */
    paymentMethod?: PaymentMethod;
}

/** Pendências de conciliação que o dono resolve: listar, ignorar, vincular a um título e criar título. */
@Injectable()
export class BankMovementsService {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        private readonly reserver: MovementDecisionReserver,
        private readonly createEntry: CreateEntryService,
        private readonly titleCreator: BankTitleCreator,
    ) {}

    /** Movimentações pendentes da empresa, as mais recentes primeiro, com as sugestões. */
    async list(companyId: string) {
        const rows = await this.movements.listByStatus(companyId, 'PENDING');
        return rows.map(row => ({
            id: row.id,
            occurredAt: row.occurredAt.toISOString(),
            amount: reais(row.amount),
            direction: row.direction,
            kind: row.kind,
            method: row.method,
            counterparty: row.counterparty,
            description: row.description,
            pendingReason: row.pendingReason,
            suggestions: row.suggestions && {
                presets: row.suggestions.presets,
                accounts: row.suggestions.accounts ?? [],
                titles: row.suggestions.titles.map(title => ({
                    ...title,
                    remaining: reais(title.remaining),
                })),
            },
        }));
    }

    /**
     * Marca a pendência como ignorada, registrando quem decidiu.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING
     */
    async ignore(companyId: string, userId: string, id: string): Promise<void> {
        await this.reserver.pendingOf(companyId, id);
        const done = await this.movements.resolve(id, 'PENDING', {
            status: 'IGNORED',
            resolvedById: userId,
        });
        if (!done) throw notPending();
    }

    /**
     * Baixa o título escolhido com o valor da movimentação; só aceita título em aberto do tipo do
     * sentido (a receber para entrada, a pagar para saída) cujo saldo é igual ao valor.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING, TITLE_NOT_FOUND,
     *   BANK_MOVEMENT_AMOUNT_MISMATCH e os bloqueios da baixa
     */
    async linkTitle(
        companyId: string,
        userId: string,
        id: string,
        titleId: string,
        options: MovementDecisionOptions = {},
    ): Promise<void> {
        const record = await this.reserver.pendingOf(companyId, id);
        const method = methodOf(record, options);
        const view = await this.titles.find(companyId, titleId);
        if (!view || view.title.type !== titleTypeOf(record.direction))
            throw new DomainError(ErrorCode.TITLE_NOT_FOUND, 'Título não encontrado.');
        if (view.title.status !== 'OPEN')
            throw new DomainError(ErrorCode.TITLE_NOT_OPEN, 'O título não está em aberto.');
        if (view.title.remainingAmount !== record.amount)
            throw new DomainError(
                ErrorCode.BANK_MOVEMENT_AMOUNT_MISMATCH,
                'O saldo do título é diferente do valor da movimentação.',
            );
        const connection = await this.reserver.connectionOf(record);
        const entryId = randomUUID();
        await this.reserver.reserve(record, 'CONCILIATED', userId, { titleId, entryId });
        await this.reserver.undoOnFailure(record, 'CONCILIATED', () =>
            this.createEntry.execute(companyId, titleId, {
                billingAccountId: connection.cashAccountId,
                principal: record.amount,
                paidAt: record.occurredAt,
                paymentMethod: method,
                description:
                    record.direction === 'IN'
                        ? 'Recebimento conciliado manualmente'
                        : 'Pagamento conciliado manualmente',
                source: 'ASAAS',
                entryId,
            }),
        );
    }

    /**
     * Cria o título do cliente e histórico escolhidos e o baixa com a movimentação.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING e os erros da criação
     *   do título e da baixa
     */
    async createTitle(
        companyId: string,
        userId: string,
        id: string,
        input: { partyId: string; presetId: string } & MovementDecisionOptions,
    ): Promise<void> {
        const record = await this.reserver.pendingOf(companyId, id);
        const method = methodOf(record, input);
        const connection = await this.reserver.connectionOf(record);
        const entryId = randomUUID();
        await this.reserver.reserve(record, 'CREATED', userId, { entryId });
        await this.reserver.undoOnFailure(record, 'CREATED', async () => {
            const { titleId } = await this.titleCreator.createAndSettle(
                connection,
                record,
                { id: input.partyId, presetId: input.presetId },
                method,
                entryId,
            );
            await this.movements.resolve(id, 'CREATED', { status: 'CREATED', titleId });
        });
    }
}
