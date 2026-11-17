import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PartyEntity } from '@/domain/entities/party.entity.js';
import { isUniqueConstraintError } from '@/utils/prisma.utils.js';
import type { TitleType } from '@/domain/ledger/title-type.js';
import { type Page, type PageRequest, pageOffset } from '@/domain/pagination.js';
import { partyDocumentTaken } from '@/domain/parties/party-document-taken.js';
import type { PartyKind } from '@/domain/parties/party-kind.js';
import type {
    IPartyRepository,
    PartyFilter,
    PartyView,
} from '@/domain/repositories/party.repository.interface.js';
import {
    PARTY_REFS,
    toAddressColumns,
    toPartyView,
} from '@/infrastructure/persistence/party.prisma.mapper.js';
import { PrismaService } from '@/infrastructure/persistence/prisma.service.js';

@Injectable()
export class PartyPrismaRepository implements IPartyRepository {
    constructor(private readonly prisma: PrismaService) {}

    async create(party: PartyEntity): Promise<void> {
        await this.guardDocument(party, () =>
            this.prisma.party.create({ data: this.toData(party) }),
        );
    }

    async findById(companyId: string, id: string): Promise<PartyView | null> {
        const row = await this.prisma.party.findFirst({
            where: { id, companyId },
            include: PARTY_REFS,
            relationLoadStrategy: 'join',
        });
        return row ? toPartyView(row) : null;
    }

    async list(
        companyId: string,
        filter: PartyFilter,
        page: PageRequest,
    ): Promise<Page<PartyView>> {
        const looksLikeDocument = /^[\d.\-/\s]+$/.test(filter.search ?? '');
        const digits = looksLikeDocument ? (filter.search?.replace(/\D/g, '') ?? '') : '';
        const where: Prisma.PartyWhereInput = {
            companyId,
            ...(filter.kind ? { kind: filter.kind } : {}),
            ...(filter.isActive === undefined ? {} : { isActive: filter.isActive }),
            ...(filter.search
                ? {
                      OR: [
                          { name: { contains: filter.search, mode: 'insensitive' } },
                          { socialReason: { contains: filter.search, mode: 'insensitive' } },
                          ...(digits ? [{ document: { contains: digits } }] : []),
                      ],
                  }
                : {}),
        };
        const [rows, total] = await this.prisma.$transaction([
            this.prisma.party.findMany({
                where,
                orderBy: { name: 'asc' },
                skip: pageOffset(page),
                take: page.pageSize,
                include: PARTY_REFS,
                relationLoadStrategy: 'join',
            }),
            this.prisma.party.count({ where }),
        ]);
        return { items: rows.map(toPartyView), page: page.page, pageSize: page.pageSize, total };
    }

    async update(companyId: string, party: PartyEntity): Promise<void> {
        await this.guardDocument(party, () =>
            this.prisma.party.update({
                where: { id: party.id, companyId },
                data: this.toData(party),
            }),
        );
    }

    async documentOwnerKind(
        companyId: string,
        document: string,
        exceptId?: string,
    ): Promise<PartyKind | null> {
        const found = await this.prisma.party.findFirst({
            where: { companyId, document, ...(exceptId ? { id: { not: exceptId } } : {}) },
            select: { kind: true },
        });
        return found?.kind ?? null;
    }

    async hasTitlesOfType(id: string, type: TitleType): Promise<boolean> {
        return (await this.prisma.title.count({ where: { partyId: id, type } })) > 0;
    }

    async isInUse(id: string): Promise<boolean> {
        return (await this.prisma.title.count({ where: { partyId: id } })) > 0;
    }

    async delete(companyId: string, id: string): Promise<void> {
        await this.prisma.party.deleteMany({ where: { id, companyId } });
    }

    async presetDefaultKinds(presetId: string): Promise<PartyKind[]> {
        const rows = await this.prisma.party.findMany({
            where: { defaultPresetId: presetId },
            select: { kind: true },
            distinct: ['kind'],
        });
        return rows.map(row => row.kind);
    }

    /** Converte a violação do índice único (corrida entre duas gravações) no erro do domínio. */
    private async guardDocument(party: PartyEntity, write: () => Promise<unknown>): Promise<void> {
        try {
            await write();
        } catch (err) {
            if (!isUniqueConstraintError(err)) throw err;
            const owner = await this.documentOwnerKind(party.companyId, party.document, party.id);
            throw partyDocumentTaken(owner ?? party.kind);
        }
    }

    private toData(party: PartyEntity) {
        return {
            id: party.id,
            companyId: party.companyId,
            kind: party.kind,
            name: party.name,
            socialReason: party.socialReason,
            document: party.document,
            email: party.email,
            phone: party.phone,
            isActive: party.isActive,
            defaultPresetId: party.defaultPresetId,
            createdAt: party.createdAt,
            ...toAddressColumns(party.address),
        };
    }
}
