import type { Firestore } from 'firebase-admin/firestore';

/** Produto deste serviço nos documentos de `workspaces`. */
export const KONTAL_PRODUCT = 'kontal';

export const workspaceDoc = (db: Firestore, workspaceId: string) =>
    db.collection('workspaces').doc(workspaceId);

/** Documento do Kontal habilitado no workspace; o id do workspace é o id da empresa. */
export const productDoc = (db: Firestore, workspaceId: string) =>
    workspaceDoc(db, workspaceId).collection('products').doc(KONTAL_PRODUCT);

export const memberDoc = (db: Firestore, workspaceId: string, uid: string) =>
    productDoc(db, workspaceId).collection('members').doc(uid);
