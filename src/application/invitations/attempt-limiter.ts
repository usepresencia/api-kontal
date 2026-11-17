/** Conta tentativas por chave numa janela de tempo, em memória. */
export class AttemptLimiter {
    private readonly attempts = new Map<string, number[]>();

    constructor(
        private readonly limit: number,
        private readonly windowMs: number,
    ) {}

    /** Registra a tentativa; devolve false se a chave já passou do limite na janela. */
    hit(key: string, now = Date.now()): boolean {
        const recent = (this.attempts.get(key) ?? []).filter(at => now - at < this.windowMs);
        if (recent.length >= this.limit) {
            this.attempts.set(key, recent);
            return false;
        }
        recent.push(now);
        this.attempts.set(key, recent);
        return true;
    }
}
