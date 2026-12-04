import type { KontalPlan } from '@/domain/subscriptions/subscription.js';

export const WORKSPACE_REGISTRY = Symbol('IWorkspaceRegistry');

export interface IWorkspaceRegistry {
    /** Registra o workspace da empresa com o Kontal habilitado no plano; repetir não altera o que existe. */
    register(workspace: { id: string; name: string; plan: KontalPlan }): Promise<void>;
}
