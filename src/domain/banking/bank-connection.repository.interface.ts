import type { BankConnectionRef } from './bank-movement.js';

export const BANK_CONNECTION_REPOSITORY = Symbol('IBankConnectionRepository');

/** Conexão ativa lida pela sincronização: o cursor do extrato e a data em que o banco foi conectado. */
export interface BankSyncConnection extends BankConnectionRef {
    connectedAt: Date;
    statementSyncedAt: Date | null;
}

/** Porta das conexões bancárias da empresa, independente do banco que as fornece. */
export interface IBankConnectionRepository {
    /** Acha a conexão pelo id, esteja ela ativa ou não. */
    findById(id: string): Promise<BankConnectionRef | null>;
    /** Acha a conexão ativa da empresa. */
    findActiveByCompany(companyId: string): Promise<BankConnectionRef | null>;
    /** Lista as conexões ativas de todas as empresas. */
    listActive(): Promise<BankSyncConnection[]>;
    /** Avança o cursor do extrato da conexão. */
    markStatementSynced(id: string, at: Date): Promise<void>;
}
