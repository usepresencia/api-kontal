import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BankFeeJournaler } from '@/application/banking/bank-fee-journaler.service.js';
import { BankTransferJournaler } from '@/application/banking/bank-transfer-journaler.service.js';
import { BankTitleCreator } from '@/application/banking/bank-title-creator.service.js';
import { CreateEntryService } from '@/application/ledger/entries/create-entry.service.js';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import {
    titleTypeOf,
    type BankConnectionRef,
    type BankMovementRecord,
} from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
    type MovementResolution,
} from '@/domain/banking/bank-movement.repository.interface.js';
import type { PaymentMethod } from '@/domain/entities/entry.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { TITLE_READ_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

const reais = (cents: number) => (cents / 100).toFixed(2);

const notPending = () =>
    new DomainError(ErrorCode.BANK_MOVEMENT_NOT_PENDING, 'A movimentação já foi resolvida.');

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

/** Pendências de conciliação que o dono resolve: listar, ignorar, vincular e criar título. */
@Injectable()
export class BankMovementsService {
    constructor(
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
        private readonly createEntry: CreateEntryService,
        private readonly titleCreator: BankTitleCreator,
        private readonly feeJournaler: BankFeeJournaler,
        private readonly transferJournaler: BankTransferJournaler,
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
        await this.pendingOf(companyId, id);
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
        const record = await this.pendingOf(companyId, id);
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
        const connection = await this.connectionOf(record);
        const entryId = randomUUID();
        await this.reserve(record, 'CONCILIATED', userId, { titleId, entryId });
        await this.undoOnFailure(record, 'CONCILIATED', () =>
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
        const record = await this.pendingOf(companyId, id);
        const method = methodOf(record, input);
        const connection = await this.connectionOf(record);
        const entryId = randomUUID();
        await this.reserve(record, 'CREATED', userId, { entryId });
        await this.undoOnFailure(record, 'CREATED', async () => {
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

    /**
     * Registra a saída pendente como tarifa do banco: lança D conta de tarifas / C caixa.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING, VALIDATION_ERROR
     *   para entrada, ASAAS_ACCOUNT_INVALID sem conta de tarifas e os bloqueios do lançamento
     */
    async registerFee(companyId: string, userId: string, id: string): Promise<void> {
        const record = await this.pendingOf(companyId, id);
        if (record.direction !== 'OUT')
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'Só saídas podem ser registradas como tarifa.',
            );
        const connection = await this.connectionOf(record);
        if (!connection.feeAccountId)
            throw new DomainError(
                ErrorCode.ASAAS_ACCOUNT_INVALID,
                'Configure a conta de tarifas antes de registrar tarifas.',
            );
        await this.reserve(record, 'JOURNALED', userId, {});
        await this.undoOnFailure(record, 'JOURNALED', () =>
            this.feeJournaler.journal(connection, record),
        );
    }

    /**
     * Registra a pendência como transferência entre o caixa da conexão e a conta de ativo escolhida:
     * saída lança D conta escolhida / C caixa; entrada, D caixa / C conta escolhida.
     * @throws DomainError BANK_MOVEMENT_NOT_FOUND, BANK_MOVEMENT_NOT_PENDING,
     *   ASAAS_ACCOUNT_INVALID para a conta do próprio caixa ou que não é de ativo e os bloqueios
     *   do lançamento
     */
    async registerTransfer(
        companyId: string,
        userId: string,
        id: string,
        accountId: string,
    ): Promise<void> {
        const record = await this.pendingOf(companyId, id);
        const connection = await this.connectionOf(record);
        if (accountId === connection.cashAccountId)
            throw new DomainError(
                ErrorCode.ASAAS_ACCOUNT_INVALID,
                'Escolha uma conta diferente do caixa do banco.',
            );
        const outgoing = record.direction === 'OUT';
        await this.reserve(record, 'JOURNALED', userId, { transferAccountId: accountId });
        const journalId = await this.undoOnFailure(
            record,
            'JOURNALED',
            async () =>
                (
                    await this.transferJournaler.journal({
                        companyId,
                        referenceId: record.id,
                        date: record.occurredAt,
                        amount: record.amount,
                        description: record.description.trim() || 'Transferência do banco',
                        debitAccountId: outgoing ? accountId : connection.cashAccountId,
                        creditAccountId: outgoing ? connection.cashAccountId : accountId,
                    })
                ).journalId,
            { transferAccountId: null },
        );
        await this.movements.resolve(record.id, 'JOURNALED', { status: 'JOURNALED', journalId });
    }

    private async pendingOf(companyId: string, id: string): Promise<BankMovementRecord> {
        const record = await this.movements.findById(companyId, id);
        if (!record)
            throw new DomainError(
                ErrorCode.BANK_MOVEMENT_NOT_FOUND,
                'Movimentação não encontrada.',
            );
        if (record.status !== 'PENDING') throw notPending();
        return record;
    }

    private async reserve(
        record: BankMovementRecord,
        status: 'CONCILIATED' | 'CREATED' | 'JOURNALED',
        userId: string,
        patch: Pick<MovementResolution, 'titleId' | 'entryId' | 'transferAccountId'>,
    ): Promise<void> {
        const reserved = await this.movements.resolve(record.id, 'PENDING', {
            status,
            ...patch,
            resolvedById: userId,
        });
        if (!reserved) throw notPending();
    }

    /** Executa a baixa já reservada; se falhar, devolve a movimentação à pendência e relança. */
    private async undoOnFailure<T>(
        record: BankMovementRecord,
        reserved: 'CONCILIATED' | 'CREATED' | 'JOURNALED',
        action: () => Promise<T>,
        clear: Partial<MovementResolution> = {},
    ): Promise<T> {
        try {
            return await action();
        } catch (error) {
            await this.movements.resolve(record.id, reserved, {
                status: 'PENDING',
                titleId: null,
                entryId: null,
                pendingReason: record.pendingReason,
                ...clear,
                resolvedById: null,
            });
            throw error;
        }
    }

    private async connectionOf(record: BankMovementRecord): Promise<BankConnectionRef> {
        const integration = await this.integrations.findById(record.connectionId);
        if (!integration)
            throw new DomainError(ErrorCode.BANK_MOVEMENT_NOT_FOUND, 'Conexão não encontrada.');
        return {
            id: integration.id,
            companyId: integration.companyId,
            provider: 'ASAAS',
            cashAccountId: integration.cashAccountId,
            feeAccountId: integration.feeAccountId,
        };
    }
}
