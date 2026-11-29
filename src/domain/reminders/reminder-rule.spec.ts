import { describe, expect, it } from 'vitest';
import { civilDay, reminderEventId, targetExpiration, validateRule } from './reminder-rule.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const noon = new Date('2026-11-12T15:00:00.000Z');

describe('targetExpiration', () => {
    it('antes: soma os dias ao dia de hoje', () => {
        expect(targetExpiration({ timing: 'BEFORE', days: 3 }, noon)).toEqual(day('2026-11-15'));
    });
    it('no dia: é o próprio dia de hoje', () => {
        expect(targetExpiration({ timing: 'ON_DUE', days: 0 }, noon)).toEqual(day('2026-11-12'));
    });
    it('depois: subtrai os dias do dia de hoje', () => {
        expect(targetExpiration({ timing: 'AFTER', days: 3 }, noon)).toEqual(day('2026-11-09'));
    });
    it('atravessa a virada de mês', () => {
        expect(targetExpiration({ timing: 'BEFORE', days: 20 }, noon)).toEqual(day('2026-12-02'));
        expect(targetExpiration({ timing: 'AFTER', days: 15 }, noon)).toEqual(day('2026-10-28'));
    });
    it('usa o dia civil de São Paulo, não o de UTC', () => {
        const lateNight = new Date('2026-11-13T01:30:00.000Z');
        expect(targetExpiration({ timing: 'ON_DUE', days: 0 }, lateNight)).toEqual(
            day('2026-11-12'),
        );
    });
});

describe('reminderEventId', () => {
    it('combina título, momento e dias', () => {
        expect(reminderEventId('t1', { timing: 'BEFORE', days: 3 })).toBe('t1:BEFORE:3');
        expect(reminderEventId('t1', { timing: 'ON_DUE', days: 0 })).toBe('t1:ON_DUE:0');
    });
    it('acrescenta o destinatário, para cada dono ter o seu envio', () => {
        expect(reminderEventId('t1', { timing: 'BEFORE', days: 3 }, 'u9')).toBe('t1:BEFORE:3:u9');
    });
});

describe('validateRule', () => {
    it.each([
        [{ timing: 'BEFORE', days: 0 }],
        [{ timing: 'BEFORE', days: 31 }],
        [{ timing: 'AFTER', days: 0 }],
        [{ timing: 'ON_DUE', days: 2 }],
    ] as const)('recusa %j', rule => {
        expect(validateRule(rule).ok).toBe(false);
    });
    it.each([
        [{ timing: 'BEFORE', days: 1 }],
        [{ timing: 'AFTER', days: 30 }],
        [{ timing: 'ON_DUE', days: 0 }],
    ] as const)('aceita %j', rule => {
        expect(validateRule(rule)).toEqual({ ok: true });
    });
});

describe('civilDay', () => {
    it('devolve a meia-noite UTC do dia civil de São Paulo', () => {
        expect(civilDay(new Date('2026-11-13T01:30:00.000Z'))).toEqual(day('2026-11-12'));
        expect(civilDay(new Date('2026-11-13T03:00:00.000Z'))).toEqual(day('2026-11-13'));
    });
});
