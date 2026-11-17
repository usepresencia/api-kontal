export interface EmailAccessGrant {
    tokenHash: string;
    userId: string;
    email: string;
    companyId: string;
    path: string;
    expiresAt: Date;
}

export interface IEmailAccessRepository {
    create(grant: EmailAccessGrant): Promise<void>;
    /** Consome atomicamente e revalida identidade, vínculo e empresa ativa. */
    consume(
        tokenHash: string,
        now: Date,
    ): Promise<{
        firebaseUid: string;
        email: string;
        companyId: string;
        path: string;
    } | null>;
}

export const EMAIL_ACCESS_REPOSITORY = Symbol('IEmailAccessRepository');
