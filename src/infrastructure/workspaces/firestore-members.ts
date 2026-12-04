import { Injectable } from '@nestjs/common';
import { FieldValue } from 'firebase-admin/firestore';
import { MembershipRole } from '@/domain/auth/membership-role.js';
import type { KontalMembershipEntry } from '@/domain/auth/kontal-memberships-claim.js';
import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';
import { KONTAL_PRODUCT, memberDoc } from '@/infrastructure/workspaces/workspace-paths.js';

const ROLES: readonly string[] = Object.values(MembershipRole);

/** Vínculos das pessoas com as empresas do Kontal, em `workspaces/{id}/products/kontal/members/{uid}`. */
@Injectable()
export class FirestoreMembers {
    /** Empresas do Kontal de que a pessoa é membro, com o papel dela em cada uma. */
    async of(uid: string): Promise<KontalMembershipEntry[]> {
        const found = await firebaseFirestore()
            .collectionGroup('members')
            .where('uid', '==', uid)
            .get();
        return found.docs.flatMap((doc): KontalMembershipEntry[] => {
            const product = doc.ref.parent.parent;
            const workspace = product?.parent.parent;
            const role: unknown = doc.get('role');
            if (product?.id !== KONTAL_PRODUCT || !workspace) return [];
            if (typeof role !== 'string' || !ROLES.includes(role)) return [];
            return [{ companyId: workspace.id, role: role as MembershipRole }];
        });
    }

    /** Deixa a pessoa exatamente nas empresas informadas: grava as novas e tira as que sobram. */
    async replace(uid: string, entries: readonly KontalMembershipEntry[]): Promise<void> {
        const db = firebaseFirestore();
        const current = new Set((await this.of(uid)).map(entry => entry.companyId));
        const wanted = new Set(entries.map(entry => entry.companyId));
        const batch = db.batch();
        for (const { companyId, role } of entries) {
            const now = FieldValue.serverTimestamp();
            batch.set(
                memberDoc(db, companyId, uid),
                {
                    uid,
                    role,
                    updatedAt: now,
                    ...(current.has(companyId) ? {} : { createdAt: now }),
                },
                { merge: true },
            );
        }
        for (const companyId of current) {
            if (!wanted.has(companyId)) batch.delete(memberDoc(db, companyId, uid));
        }
        await batch.commit();
    }
}
