import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
    IWhatsAppRepository,
    WhatsAppProvider,
    WhatsAppUpdate,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { PrismaService } from './prisma.service.js';

const conflict = () =>
    new DomainError(
        ErrorCode.WHATSAPP_UNAVAILABLE,
        'A conexão está em uso ou pertence a outra configuração. Atualize e tente novamente.',
    );
@Injectable()
export class WhatsAppPrismaRepository implements IWhatsAppRepository {
    constructor(private readonly db: PrismaService) {}
    async lastInboundAt(companyId: string, connectionId: string, recipientPhone: string) {
        const row = await this.db.whatsAppCustomerWindow.findFirst({
            where: {
                connectionId,
                recipientPhone,
                connection: { companyId, provider: 'META', company: { isActive: true } },
            },
            select: { lastInboundAt: true },
        });
        return row?.lastInboundAt ?? null;
    }
    async recordInbound(companyId: string, connectionId: string, recipient: string, at: Date) {
        await this.db.$executeRaw`
            INSERT INTO "WhatsAppCustomerWindow" ("connectionId", "recipientPhone", "lastInboundAt")
            SELECT c.id, ${recipient}, ${at} FROM "WhatsAppConnection" c
            JOIN "Company" company ON company.id = c."companyId"
            WHERE c.id = ${connectionId} AND c."companyId" = ${companyId}
                AND c.provider = 'META' AND company."isActive" = true
            ON CONFLICT ("connectionId", "recipientPhone") DO UPDATE
            SET "lastInboundAt" = GREATEST("WhatsAppCustomerWindow"."lastInboundAt", EXCLUDED."lastInboundAt")
        `;
    }
    find(companyId: string) {
        return this.db.whatsAppConnection.findUnique({
            where: { companyId, company: { isActive: true } },
        });
    }
    findById(id: string) {
        return this.db.whatsAppConnection.findUnique({
            where: { id, company: { isActive: true } },
        });
    }
    findMeta(phoneNumberId: string, wabaId: string) {
        return this.db.whatsAppConnection.findFirst({
            where: { phoneNumberId, wabaId, provider: 'META', company: { isActive: true } },
        });
    }
    async reserve(companyId: string, provider: WhatsAppProvider) {
        if (
            !(await this.db.company.findFirst({
                where: { id: companyId, isActive: true },
                select: { id: true },
            }))
        )
            throw conflict();
        let row = await this.find(companyId);
        if (row && (row.provider !== provider || row.status === 'CONNECTED')) throw conflict();
        if (!row) {
            const id = randomUUID();
            try {
                row = await this.db.whatsAppConnection.create({
                    data: {
                        id,
                        companyId,
                        provider,
                        instanceName: provider === 'EVOLUTION' ? `kontal-${id}` : null,
                    },
                });
            } catch (error) {
                if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
                    throw conflict();
                throw error;
            }
        }
        return row;
    }
    async claim(companyId: string, id: string) {
        const result = await this.db.whatsAppConnection.updateMany({
            where: {
                companyId,
                id,
                OR: [{ operationUntil: null }, { operationUntil: { lt: new Date() } }],
            },
            data: { operationUntil: new Date(Date.now() + 120_000), lastOperationAt: new Date() },
        });
        if (result.count !== 1) throw conflict();
    }
    async release(companyId: string, id: string) {
        await this.db.whatsAppConnection.updateMany({
            where: { companyId, id },
            data: { operationUntil: null },
        });
    }
    async update(companyId: string, id: string, data: WhatsAppUpdate) {
        const { blockers, ...fields } = data;
        try {
            return await this.db.whatsAppConnection.update({
                where: { id, companyId },
                data: {
                    ...fields,
                    ...(blockers === undefined
                        ? {}
                        : { blockers: blockers as Prisma.InputJsonValue }),
                },
            });
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                ['P2002', 'P2025'].includes(error.code)
            )
                throw conflict();
            throw error;
        }
    }
    async remove(companyId: string, id: string) {
        await this.db.whatsAppConnection.deleteMany({ where: { companyId, id } });
    }
    async setAuthorization(
        companyId: string,
        id: string,
        userId: string,
        hash: string,
        expiresAt: Date,
    ) {
        await this.db.whatsAppConnection.update({
            where: { companyId, id },
            data: { oauthUserId: userId, oauthStateHash: hash, oauthExpiresAt: expiresAt },
        });
    }
    async consumeAuthorization(companyId: string, id: string, userId: string, hash: string) {
        const result = await this.db.whatsAppConnection.updateMany({
            where: {
                companyId,
                id,
                oauthUserId: userId,
                oauthStateHash: hash,
                oauthExpiresAt: { gt: new Date() },
            },
            data: { oauthStateHash: null, oauthExpiresAt: null, oauthUserId: null },
        });
        if (result.count !== 1)
            throw new DomainError(
                ErrorCode.FORBIDDEN,
                'Autorização expirada ou inválida. Inicie novamente a conexão.',
            );
    }
}
