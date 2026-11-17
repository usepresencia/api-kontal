import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { type PartyKind, partyNoun } from '@/domain/parties/party-kind.js';

/** Erro de documento repetido, nomeando o papel do cadastro que já tem o documento. */
export function partyDocumentTaken(ownerKind: PartyKind): DomainError {
    return new DomainError(
        ErrorCode.PARTY_DOCUMENT_TAKEN,
        `Já existe um ${partyNoun(ownerKind)} com este documento`,
    );
}
