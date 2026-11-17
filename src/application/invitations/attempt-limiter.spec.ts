import { AttemptLimiter } from './attempt-limiter.js';

it('barra a chave que passou do limite dentro da janela e libera depois dela', () => {
    const limiter = new AttemptLimiter(2, 1000);
    expect(limiter.hit('a', 0)).toBe(true);
    expect(limiter.hit('a', 10)).toBe(true);
    expect(limiter.hit('a', 20)).toBe(false);
    expect(limiter.hit('a', 1011)).toBe(true);
});

it('não guarda para sempre as chaves que não voltam', () => {
    const limiter = new AttemptLimiter(10, 1000);
    for (let i = 0; i < 500; i++) limiter.hit(`chave-${i}`, 0);
    limiter.hit('nova', 5000);
    expect(limiter.size).toBe(1);
});
