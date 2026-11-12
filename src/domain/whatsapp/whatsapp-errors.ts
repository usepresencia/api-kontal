import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';

export class ProviderRequestError extends DomainError {
    constructor(
        readonly providerCode?: number,
        readonly httpStatus?: number,
    ) {
        super(
            ErrorCode.WHATSAPP_PROVIDER_ERROR,
            'Não foi possível concluir a operação no WhatsApp. Tente novamente.',
        );
    }
}
export const providerUnavailable = () =>
    new DomainError(
        ErrorCode.WHATSAPP_PROVIDER_ERROR,
        'Não foi possível concluir a operação no WhatsApp. Tente novamente.',
    );
export const notConfigured = () =>
    new DomainError(
        ErrorCode.WHATSAPP_NOT_CONFIGURED,
        'Integração WhatsApp não configurada para o Kontal.',
    );
export const unavailable = () =>
    new DomainError(
        ErrorCode.WHATSAPP_UNAVAILABLE,
        'Conecte um número WhatsApp com permissão de envio para esta empresa.',
    );
export const validationError = (message: string) =>
    new DomainError(ErrorCode.VALIDATION_ERROR, message);
