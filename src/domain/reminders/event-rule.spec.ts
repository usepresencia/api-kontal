import { describe, expect, it } from 'vitest';
import { DEFAULT_EVENT_RULES, eventPurpose, eventTexts, eventType } from './event-rule.js';

describe('regras de evento', () => {
    it('o padrão tem quatro regras: pagar criada e paga ligadas, receber criada desligada e recebida ligada', () => {
        expect(DEFAULT_EVENT_RULES).toEqual([
            { kind: 'PAYABLE', event: 'CREATED', isActive: true },
            { kind: 'PAYABLE', event: 'SETTLED', isActive: true },
            { kind: 'RECEIVABLE', event: 'CREATED', isActive: false },
            { kind: 'RECEIVABLE', event: 'SETTLED', isActive: true },
        ]);
    });
    it('cada evento usa a sua finalidade de template', () => {
        expect(eventPurpose('CREATED')).toBe('title_created');
        expect(eventPurpose('SETTLED')).toBe('title_settled');
    });
    it('mapeia tipo de conta e evento para o tipo de notificação', () => {
        expect(eventType('PAYABLE', 'CREATED')).toBe('PAYABLE_CREATED');
        expect(eventType('PAYABLE', 'SETTLED')).toBe('PAYABLE_PAID');
        expect(eventType('RECEIVABLE', 'CREATED')).toBe('RECEIVABLE_CREATED');
        expect(eventType('RECEIVABLE', 'SETTLED')).toBe('RECEIVABLE_RECEIVED');
    });
    it('escreve o título do aviso de cada evento', () => {
        expect(eventTexts('PAYABLE', 'CREATED').title).toBe('Nova conta a pagar criada');
        expect(eventTexts('PAYABLE', 'SETTLED').title).toBe('Pagamento realizado');
        expect(eventTexts('RECEIVABLE', 'CREATED').title).toBe('Nova conta a receber criada');
        expect(eventTexts('RECEIVABLE', 'SETTLED').title).toBe('Recebimento confirmado');
    });
});
