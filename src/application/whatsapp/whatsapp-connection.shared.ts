import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { IWhatsAppRepository, WhatsAppConnection } from '@/domain/whatsapp/whatsapp.ports.js';

/** Visão pública da conexão de WhatsApp, sem credenciais. */
export function toWhatsAppView(row: WhatsAppConnection) {
    return {
        id: row.id,
        provider: row.provider,
        status: row.status,
        phoneNumber: row.phoneNumber,
        displayName: row.displayName,
        canSend: row.canSend,
        blockers: Array.isArray(row.blockers)
            ? row.blockers
                  .filter((v): v is string => typeof v === 'string')
                  .map(v => v.slice(0, 250))
            : [],
        qualityRating: row.qualityRating,
        checkedAt: row.checkedAt,
        connectedAt: row.createdAt,
    };
}

/**
 * Devolve a conexão da empresa quando ela tem o id informado.
 * @throws DomainError NOT_FOUND
 */
export async function ownConnection(
    repo: IWhatsAppRepository,
    companyId: string,
    id: string,
): Promise<WhatsAppConnection> {
    const row = await repo.find(companyId);
    if (!row || row.id !== id)
        throw new DomainError(ErrorCode.NOT_FOUND, 'Conexão WhatsApp não encontrada.');
    return row;
}
