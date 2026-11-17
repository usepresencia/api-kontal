import type { PartyEntity } from '@/domain/entities/party.entity.js';
import type { TitleType } from '@/domain/ledger/title-type.js';
import type { Page, PageRequest } from '@/domain/pagination.js';
import type { PartyKind } from '@/domain/parties/party-kind.js';

/** Contraparte com o nome do preset padrão, lido na mesma consulta. */
export interface PartyView {
    party: PartyEntity;
    defaultPresetName: string | null;
}

export interface PartyFilter {
    kind?: PartyKind;
    isActive?: boolean;
    search?: string;
}

export interface IPartyRepository {
    create(party: PartyEntity): Promise<void>;
    /** Devolve a contraparte só se for do tenant. */
    findById(companyId: string, id: string): Promise<PartyView | null>;
    list(companyId: string, filter: PartyFilter, page: PageRequest): Promise<Page<PartyView>>;
    update(companyId: string, party: PartyEntity): Promise<void>;
    /** Papel do cadastro do tenant que já tem o documento, ignorando o id informado; `null` se nenhum. */
    documentOwnerKind(
        companyId: string,
        document: string,
        exceptId?: string,
    ): Promise<PartyKind | null>;
    /** Indica se a contraparte tem títulos do tipo informado. */
    hasTitlesOfType(id: string, type: TitleType): Promise<boolean>;
    /** Indica se algum título usa a contraparte. */
    isInUse(id: string): Promise<boolean>;
    delete(companyId: string, id: string): Promise<void>;
    /** Papéis distintos dos cadastros que usam o preset como padrão; vazio se nenhum. */
    presetDefaultKinds(presetId: string): Promise<PartyKind[]>;
}
