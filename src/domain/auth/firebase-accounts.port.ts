import type { KontalMembershipEntry } from '@/domain/auth/kontal-memberships-claim.js';

/** Conta do Firebase Auth com as empresas do Kontal que ela acessa (claim `kontalMemberships`). */
export interface FirebaseAccount {
    uid: string;
    memberships: KontalMembershipEntry[];
}

export interface IFirebaseAccounts {
    findByEmail(email: string): Promise<FirebaseAccount | null>;
    create(input: { email: string; name?: string }): Promise<FirebaseAccount>;
    /** Grava a claim `kontalMemberships`, preservando as demais claims da conta. */
    setMemberships(uid: string, memberships: KontalMembershipEntry[]): Promise<void>;
    /** Indica se a conta entra com e-mail e senha. */
    hasPassword(uid: string): Promise<boolean>;
    /** Custom token para abrir a sessão da conta. */
    customToken(uid: string): Promise<string>;
    setPassword(uid: string, password: string): Promise<void>;
    /** Marca o e-mail da conta como verificado. */
    verifyEmail(uid: string): Promise<void>;
}
