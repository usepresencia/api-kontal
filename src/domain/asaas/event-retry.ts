/** Tentativas de processar um evento do Asaas antes de desistir (com espera crescente entre elas). */
export const EVENT_MAX_ATTEMPTS = 8;

/** O evento pode ser tentado de novo: espera 1, 2, 4... minutos conforme as tentativas já feitas. */
export function isDueForRetry(attempts: number, lastAttemptAt: Date | null, now: Date): boolean {
    if (attempts >= EVENT_MAX_ATTEMPTS) return false;
    if (attempts === 0 || !lastAttemptAt) return true;
    return now.getTime() - lastAttemptAt.getTime() >= 2 ** (attempts - 1) * 60_000;
}
