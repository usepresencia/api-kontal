/** Papel do cliente ou fornecedor para o tenant: quem compra dele, quem vende a ele, ou os dois. */
export const PartyKind = { CLIENT: 'CLIENT', SUPPLIER: 'SUPPLIER', BOTH: 'BOTH' } as const;

export type PartyKind = (typeof PartyKind)[keyof typeof PartyKind];

const NOUNS: Record<PartyKind, string> = {
    CLIENT: 'cliente',
    SUPPLIER: 'fornecedor',
    BOTH: 'cliente ou fornecedor',
};

/** Nome do papel nas mensagens: "cliente", "fornecedor" ou, quando é os dois, "cliente ou fornecedor". */
export function partyNoun(kind: PartyKind): string {
    return NOUNS[kind];
}

/** Papel que resume vários cadastros: o comum a todos ou, se diferem, os dois; `null` sem cadastros. */
export function mergePartyKinds(kinds: readonly PartyKind[]): PartyKind | null {
    const unique = new Set(kinds);
    if (unique.size === 0) return null;
    return unique.size === 1 ? kinds[0] : PartyKind.BOTH;
}
