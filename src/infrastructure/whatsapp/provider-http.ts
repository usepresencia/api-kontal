import { ProviderRequestError, providerUnavailable } from '@/domain/whatsapp/whatsapp-errors.js';

export async function providerJson(
    url: string,
    init: RequestInit = {},
    allowMissing = false,
): Promise<unknown> {
    try {
        const response = await fetch(url, {
            ...init,
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
        });
        if (allowMissing && response.status === 404) return {};
        if (!response.ok) {
            const payload: unknown = await response.json().catch(() => null);
            const code =
                payload &&
                typeof payload === 'object' &&
                'error' in payload &&
                payload.error &&
                typeof payload.error === 'object' &&
                'code' in payload.error &&
                typeof payload.error.code === 'number'
                    ? payload.error.code
                    : undefined;
            throw new ProviderRequestError(code, response.status);
        }
        return response.status === 204 ? {} : await response.json();
    } catch (error) {
        if (error instanceof ProviderRequestError) throw error;
        throw providerUnavailable();
    }
}
