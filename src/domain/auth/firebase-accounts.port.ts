import type { KontalMembershipEntry } from '@/domain/auth/kontal-memberships-claim.js';

/** Conta do Firebase Auth com as empresas do Kontal de que ela é membro. */
export interface FirebaseAccount {
    uid: string;
    memberships: KontalMembershipEntry[];
    /** Conta ativa que nunca teve forma de entrar nem acesso concedido. */
    awaitsFirstPassword: boolean;
}

export interface IFirebaseAccounts {
    findByEmail(email: string): Promise<FirebaseAccount | null>;
    create(input: { email: string; name?: string }): Promise<FirebaseAccount>;
    /** Deixa a conta exatamente nas empresas informadas, com o papel dela em cada uma. */
    setMemberships(uid: string, memberships: KontalMembershipEntry[]): Promise<void>;
    /** Código de uso único que permite gravar a senha da conta. */
    passwordCode(email: string): Promise<string>;
}
