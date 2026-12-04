import { Injectable } from '@nestjs/common';
import type { DocumentReference, DocumentData } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { initialStatus } from '@/domain/subscriptions/initial-status.js';
import type { KontalPlan } from '@/domain/subscriptions/subscription.js';
import type { IWorkspaceRegistry } from '@/domain/workspaces/workspace-registry.interface.js';
import { firebaseFirestore } from '@/infrastructure/auth/firebase.config.js';
import { productDoc, workspaceDoc } from '@/infrastructure/workspaces/workspace-paths.js';

const ALREADY_EXISTS = 6;

/** Cria `workspaces/{id}` e `workspaces/{id}/products/kontal`, já com o plano, no Firestore. */
@Injectable()
export class FirestoreWorkspaceRegistry implements IWorkspaceRegistry {
    async register({
        id,
        name,
        plan,
    }: {
        id: string;
        name: string;
        plan: KontalPlan;
    }): Promise<void> {
        const db = firebaseFirestore();
        const now = FieldValue.serverTimestamp();
        await this.createIfAbsent(workspaceDoc(db, id), {
            name,
            status: 'active',
            createdAt: now,
        });
        await this.createIfAbsent(productDoc(db, id), {
            plan,
            status: initialStatus(plan),
            createdAt: now,
            updatedAt: now,
        });
    }

    private async createIfAbsent(ref: DocumentReference, data: DocumentData): Promise<void> {
        try {
            await ref.create(data);
        } catch (error) {
            if ((error as { code?: number }).code !== ALREADY_EXISTS) throw error;
        }
    }
}
