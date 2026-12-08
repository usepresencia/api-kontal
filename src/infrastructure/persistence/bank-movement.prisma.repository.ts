import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { BankMovementRecord } from '@/domain/banking/bank-movement.js';
import type {
    IBankMovementRepository,
    MovementResolution,
} from '@/domain/banking/bank-movement.repository.interface.js';
import { PrismaService } from './prisma.service.js';

type Row = Prisma.BankMovementGetPayload<object>;

const toCents = (value: Prisma.Decimal) => Math.round(Number(value) * 100);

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
});

@Injectable()
export class BankMovementPrismaRepository implements IBankMovementRepository {
    constructor(private readonly db: PrismaService) {}

    async record(
        connection: Parameters<IBankMovementRepository['record']>[0],
        movement: Parameters<IBankMovementRepository['record']>[1],
    ) {
        try {
            const row = await this.db.bankMovement.create({
                data: {
                    companyId: connection.companyId,
                    connectionId: connection.id,
                    provider: connection.provider,
                    externalId: movement.externalId,
                    direction: movement.direction,
                    kind: movement.kind,
                    amount: movement.amount / 100,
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

    async resolve(id: string, from: BankMovementRecord['status'], patch: MovementResolution) {
        const { count } = await this.db.bankMovement.updateMany({
            where: { id, status: from },
            data: {
                status: patch.status,
                titleId: patch.titleId,
                entryId: patch.entryId,
                pendingReason: patch.pendingReason ?? null,
            },
        });
        return count === 1;
    }
}
