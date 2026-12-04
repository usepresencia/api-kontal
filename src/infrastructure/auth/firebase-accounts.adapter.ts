import { Injectable } from '@nestjs/common';
import type { UserRecord } from 'firebase-admin/auth';
import type { FirebaseAccount, IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import type { KontalMembershipEntry } from '@/domain/auth/kontal-memberships-claim.js';
import { firebaseAuth } from '@/infrastructure/auth/firebase.config.js';
import { FirestoreMembers } from '@/infrastructure/workspaces/firestore-members.js';

/** Contas do Firebase Auth; os vínculos com as empresas ficam no Firestore (`FirestoreMembers`). */
@Injectable()
export class FirebaseAccountsAdapter implements IFirebaseAccounts {
    constructor(private readonly members: FirestoreMembers) {}

    async findByEmail(email: string): Promise<FirebaseAccount | null> {
        try {
            return await this.toAccount(await firebaseAuth().getUserByEmail(email));
        } catch (error) {
            if ((error as { code?: string }).code === 'auth/user-not-found') return null;
            throw error;
        }
    }

    async create(input: { email: string; name?: string }): Promise<FirebaseAccount> {
        const record = await firebaseAuth().createUser({
            email: input.email,
            ...(input.name ? { displayName: input.name } : {}),
        });
        return this.toAccount(record);
    }

    async setMemberships(uid: string, memberships: KontalMembershipEntry[]): Promise<void> {
        await this.members.replace(uid, memberships);
    }

    private async toAccount(record: UserRecord): Promise<FirebaseAccount> {
        const memberships = await this.members.of(record.uid);
        return {
            uid: record.uid,
            memberships,
            awaitsFirstPassword:
                !record.disabled &&
                !record.providerData?.length &&
                Object.keys(record.customClaims ?? {}).length === 0 &&
                memberships.length === 0,
        };
    }

    async passwordCode(email: string): Promise<string> {
        const link = await firebaseAuth().generatePasswordResetLink(email);
        const code = new URL(link).searchParams.get('oobCode');
        if (!code) throw new Error('O Firebase não devolveu o código de redefinição de senha.');
        return code;
    }
}
