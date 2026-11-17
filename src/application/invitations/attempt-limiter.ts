/** Conta tentativas por chave numa janela de tempo, em memória; chaves vencidas são descartadas. */
export class AttemptLimiter {
    private readonly attempts = new Map<string, number[]>();

    constructor(
        private readonly limit: number,
        private readonly windowMs: number,
    ) {}

    /** Quantidade de chaves guardadas. */
    get size(): number {
        return this.attempts.size;
    }

    /** Registra a tentativa; devolve false se a chave já passou do limite na janela. */
    hit(key: string, now = Date.now()): boolean {
        this.prune(now);
        const recent = this.attempts.get(key) ?? [];
        if (recent.length >= this.limit) return false;
        this.attempts.set(key, [...recent, now]);
        return true;
    }

    private prune(now: number): void {
        for (const [key, times] of this.attempts) {
            const recent = times.filter(at => now - at < this.windowMs);
            if (recent.length) this.attempts.set(key, recent);
            else this.attempts.delete(key);
        }
    }
}
