/** Indica se o erro tem o código informado do Prisma. */
function hasErrorCode(err: unknown, code: string): boolean {
    return (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: unknown }).code === code
    );
}

/** Indica se o erro é uma violação de constraint única (P2002) do Prisma. */
export function isUniqueConstraintError(err: unknown): boolean {
    return hasErrorCode(err, 'P2002');
}

/** Indica se o erro é uma violação de chave estrangeira (P2003) do Prisma. */
export function isForeignKeyConstraintError(err: unknown): boolean {
    return hasErrorCode(err, 'P2003');
}
