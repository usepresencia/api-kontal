import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MovementSuggestions } from '@/domain/banking/movement-suggestions.js';
import type {
    BankConnectionRef,
    BankMovementRecord,
    NormalizedMovement,
} from '@/domain/banking/bank-movement.js';
import type {
    IBankMovementRepository,
    MovementResolution,
    ResolvedTransferCandidateQuery,
    TransferCandidateQuery,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { toCents, toDecimal } from './money.mapper.js';
import { PrismaService } from './prisma.service.js';

type Row = Prisma.BankMovementGetPayload<object>;

const OLDEST_FIRST: Prisma.BankMovementOrderByWithRelationInput[] = [
    { occurredAt: 'asc' },
    { createdAt: 'asc' },
];

/** Filtro comum das pontas de transferência: empresa, outras conexões, sentido, valor e janela. */
const transferWindow = (
    companyId: string,
    excludeConnectionId: string,
    query: TransferCandidateQuery,
): Prisma.BankMovementWhereInput => ({
    companyId,
    connectionId: { not: excludeConnectionId },
    direction: query.direction,
    amount: toDecimal(query.amount),
    occurredAt: { gte: query.from, lte: query.to },
});

const toRecord = (row: Row): BankMovementRecord => ({
    id: row.id,
    companyId: row.companyId,
    connectionId: row.connectionId,
    provider: row.provider as BankMovementRecord['provider'],
    externalId: row.externalId,
    direction: row.direction as BankMovementRecord['direction'],
    kind: row.kind,
    amount: toCents(row.amount),
    occurredAt: row.occurredAt,
    method: row.method,
    counterparty: { name: row.counterpartyName, document: row.counterpartyDoc },
    description: row.description,
    externalPaymentId: row.externalPaymentId,
    status: row.status,
    pendingReason: row.pendingReason,
    titleId: row.titleId,
    entryId: row.entryId,
    journalId: row.journalId,
    transferAccountId: row.transferAccountId,
    suggestions: row.suggestions as unknown as MovementSuggestions | null,
    notifiedAt: row.notifiedAt,
    resolvedById: row.resolvedById,
    resolvedAt: row.resolvedAt,
});

@Injectable()
export class BankMovementPrismaRepository implements IBankMovementRepository {
    constructor(private readonly db: PrismaService) {}

    async record(connection: BankConnectionRef, movement: NormalizedMovement) {
        try {
            const row = await this.db.bankMovement.create({
                data: {
                    companyId: connection.companyId,
                    connectionId: connection.id,
                    provider: connection.provider,
                    externalId: movement.externalId,
                    direction: movement.direction,
                    kind: movement.kind,
                    amount: toDecimal(movement.amount),
                    occurredAt: movement.occurredAt,
                    method: movement.method,
                    counterpartyName: movement.counterparty.name,
                    counterpartyDoc: movement.counterparty.document,
                    description: movement.description,
                    externalPaymentId: movement.externalPaymentId,
                },
            });
            return toRecord(row);
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
                return null;
            throw error;
        }
    }

    async findByPayment(connectionId: string, externalPaymentId: string) {
        const row = await this.db.bankMovement.findFirst({
            where: { connectionId, externalPaymentId },
        });
        return row ? toRecord(row) : null;
    }

    async findById(companyId: string, id: string) {
        const row = await this.db.bankMovement.findFirst({ where: { id, companyId } });
        return row ? toRecord(row) : null;
    }

    async listByStatus(companyId: string, status: BankMovementRecord['status']) {
        const rows = await this.db.bankMovement.findMany({
            where: { companyId, status },
            orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        });
        return rows.map(toRecord);
    }

    async listPendingByKind(connectionId: string, kind: BankMovementRecord['kind']) {
        const rows = await this.db.bankMovement.findMany({
            where: { connectionId, kind, status: 'PENDING' },
            orderBy: OLDEST_FIRST,
        });
        return rows.map(toRecord);
    }

    async listOpenTransferCandidates(
        companyId: string,
        excludeConnectionId: string,
        query: TransferCandidateQuery,
    ) {
        const rows = await this.db.bankMovement.findMany({
            where: {
                ...transferWindow(companyId, excludeConnectionId, query),
                status: 'PENDING',
                pendingReason: 'TRANSFER_ACCOUNT_NEEDED',
            },
            orderBy: OLDEST_FIRST,
        });
        return rows.map(toRecord);
    }

    async listResolvedTransferCandidates(
        companyId: string,
        excludeConnectionId: string,
        query: ResolvedTransferCandidateQuery,
    ) {
        const rows = await this.db.bankMovement.findMany({
            where: {
                ...transferWindow(companyId, excludeConnectionId, query),
                status: 'JOURNALED',
                journalId: { not: null },
                transferAccountId: query.transferAccountId,
            },
            orderBy: OLDEST_FIRST,
        });
        if (rows.length === 0) return [];
        const sharing = await this.db.bankMovement.groupBy({
            by: ['journalId'],
            where: { journalId: { in: rows.map(row => row.journalId!) } },
            _count: { _all: true },
        });
        const taken = new Set(
            sharing.filter(group => group._count._all > 1).map(group => group.journalId),
        );
        return rows.filter(row => !taken.has(row.journalId)).map(toRecord);
    }

    async listDueForReminder(before: Date) {
        const rows = await this.db.bankMovement.findMany({
            where: {
                status: 'PENDING',
                OR: [{ notifiedAt: null }, { notifiedAt: { lt: before } }],
                connection: { status: { not: 'DISCONNECTED' }, company: { isActive: true } },
            },
            orderBy: { createdAt: 'asc' },
        });
        return rows.map(toRecord);
    }

    async markNotified(id: string, at: Date) {
        await this.db.bankMovement.update({ where: { id }, data: { notifiedAt: at } });
    }

    async resolve(id: string, from: BankMovementRecord['status'], patch: MovementResolution) {
        const { count } = await this.db.bankMovement.updateMany({
            where: { id, status: from },
            data: {
                status: patch.status,
                titleId: patch.titleId,
                entryId: patch.entryId,
                journalId: patch.journalId,
                transferAccountId: patch.transferAccountId,
                pendingReason: patch.pendingReason ?? null,
                ...(patch.suggestions === undefined
                    ? {}
                    : {
                          suggestions:
                              patch.suggestions === null
                                  ? Prisma.DbNull
                                  : (patch.suggestions as unknown as Prisma.InputJsonValue),
                      }),
                ...(patch.resolvedById === undefined
                    ? {}
                    : {
                          resolvedById: patch.resolvedById,
                          resolvedAt: patch.resolvedById === null ? null : new Date(),
                      }),
            },
        });
        return count === 1;
    }
}
