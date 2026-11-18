/** Nome da empresa e do dono mais antigo, lidos junto do pedido de consentimento. */
export const consentCompanySelect = {
    select: {
        name: true,
        memberships: {
            where: { role: 'OWNER' as const, isActive: true },
            orderBy: { joinedAt: 'asc' as const },
            take: 1,
            select: { user: { select: { name: true } } },
        },
    },
};

/** Primeiro nome do dono lido pelo `consentCompanySelect`, ou vazio se não houver. */
export function ownerFirstName(company: { memberships: { user: { name: string } }[] }): string {
    const owner = company.memberships[0]?.user.name ?? '';
    return owner.trim().split(/\s+/)[0] ?? '';
}
