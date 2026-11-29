import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

/** Erro de falha na comunicação com o Asaas. */
export const asaasFailure = () =>
    new DomainError(ErrorCode.ASAAS_REQUEST_FAILED, 'Não foi possível falar com o Asaas agora.');

/** Erro de cobrança que não pode ser feita, com a mensagem informada. */
export const notPossible = (message: string) =>
    new DomainError(ErrorCode.CHARGE_NOT_POSSIBLE, message);
