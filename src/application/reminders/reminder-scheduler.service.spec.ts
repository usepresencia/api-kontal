import { describe, expect, it } from 'vitest';
import type { ReminderRule } from '@/domain/reminders/reminder-rule.repository.interface.js';
import type {
    DueTitle,
    IReminderScheduleRepository,
    PartyReminderEnqueueInput,
    ReminderEnqueueInput,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';
import { ReminderSchedulerService } from './reminder-scheduler.service.js';

const NOW = new Date('2026-11-12T11:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function rule(partial: Partial<ReminderRule>): ReminderRule {
    return {
        id: 'rule-1',
        companyId: 'c1',
        kind: 'PAYABLE',
        timing: 'BEFORE',
        days: 3,
        isActive: true,
        templateId: null,
        ...partial,
    };
}

function fake(options: {
    rules: ReminderRule[];
    titles?: Record<string, DueTitle[]>;
    owners?: string[];
}) {
    const queries: { expiration: string; createdBefore?: Date; kind: string }[] = [];
    const seen = new Set<string>();
    const sent: ReminderEnqueueInput[] = [];
    const partySent: PartyReminderEnqueueInput[] = [];
    const repo: IReminderScheduleRepository = {
        activeRules: async () => options.rules,
        dueTitles: async (_company, kind, expiration, createdBefore) => {
            queries.push({
                expiration: expiration.toISOString().slice(0, 10),
                createdBefore,
                kind,
            });
            return options.titles?.[expiration.toISOString().slice(0, 10)] ?? [];
        },
        ownerIds: async () => options.owners ?? ['u1'],
        enqueue: async input => {
            if (seen.has(input.eventId)) return 0;
            seen.add(input.eventId);
            sent.push(input);
            return 1;
        },
        titleForEvent: async () => null,
        enqueueForParty: async input => {
            const key = `${input.eventId}|${input.channel}`;
            if (seen.has(key)) return 0;
            seen.add(key);
            partySent.push(input);
            return 1;
        },
    };
    return { repo, queries, sent, partySent };
}

const title = (partial: Partial<DueTitle> = {}): DueTitle => ({
    id: 't1',
    companyId: 'c1',
    description: 'Aluguel do escritório',
    amount: 4800,
    expirationDate: day('2026-11-15'),
    partyId: 'p1',
    party: {
        id: 'p1',
        name: 'Acme Comércio',
        email: 'financeiro@acme.example',
        phone: '(11) 98888-7777',
        emailConsent: null,
        whatsappConsent: 'ACCEPTED',
    },
    ...partial,
});

describe('ReminderSchedulerService', () => {
    it('cria um envio por dono para o título que vence em 3 dias', async () => {
        const { repo, sent } = fake({
            rules: [rule({})],
            titles: { '2026-11-15': [title()] },
            owners: ['u1', 'u2'],
        });
        const result = await new ReminderSchedulerService(repo).run(NOW);
        expect(result.created).toBe(2);
        expect(sent.map(s => s.eventId)).toEqual(['t1:BEFORE:3:u1', 't1:BEFORE:3:u2']);
        expect(sent[0]).toMatchObject({
            type: 'PAYABLE_DUE',
            title: 'Conta a pagar vence em 3 dias',
            titleId: 't1',
            ruleId: 'rule-1',
            expirationSnapshot: day('2026-11-15'),
        });
        expect(sent[0].description).toContain('Aluguel do escritório');
        expect(sent[0].description).toContain('4.800,00');
    });

    it('rodar duas vezes no mesmo dia não cria entrega repetida', async () => {
        const { repo } = fake({ rules: [rule({})], titles: { '2026-11-15': [title()] } });
        const service = new ReminderSchedulerService(repo);
        expect((await service.run(NOW)).created).toBe(1);
        expect((await service.run(NOW)).created).toBe(0);
    });

    it('depois do vencimento usa o tipo de atraso e o texto de atraso', async () => {
        const { repo, sent } = fake({
            rules: [rule({ timing: 'AFTER', days: 3 })],
            titles: { '2026-11-09': [title({ expirationDate: day('2026-11-09') })] },
        });
        await new ReminderSchedulerService(repo).run(NOW);
        expect(sent[0]).toMatchObject({
            type: 'PAYABLE_OVERDUE',
            title: 'Conta a pagar venceu há 3 dias',
        });
    });

    it('no dia do vencimento avisa que vence hoje', async () => {
        const { repo, sent } = fake({
            rules: [rule({ timing: 'ON_DUE', days: 0 })],
            titles: { '2026-11-12': [title({ expirationDate: day('2026-11-12') })] },
        });
        await new ReminderSchedulerService(repo).run(NOW);
        expect(sent[0].title).toBe('Conta a pagar vence hoje');
    });

    it('recupera o dia anterior apenas para títulos que já existiam na véspera', async () => {
        const { repo, queries } = fake({ rules: [rule({})] });
        await new ReminderSchedulerService(repo).run(NOW);
        expect(queries).toHaveLength(2);
        expect(queries[0]).toMatchObject({ expiration: '2026-11-15', createdBefore: undefined });
        expect(queries[1].expiration).toBe('2026-11-14');
        expect(queries[1].createdBefore).toEqual(new Date('2026-11-11T11:00:00.000Z'));
    });

    it('não envia contas a receber ao dono', async () => {
        const { repo, sent } = fake({
            rules: [rule({ kind: 'RECEIVABLE' })],
            titles: { '2026-11-15': [title()] },
        });
        await new ReminderSchedulerService(repo).run(NOW);
        expect(sent).toHaveLength(0);
    });

    describe('contas a receber (contraparte)', () => {
        const receivable = rule({ kind: 'RECEIVABLE', id: 'rule-r' });
        const party = (partial: Partial<DueTitle['party']>) => ({
            ...title().party,
            ...partial,
        });

        it('cria um envio por canal permitido: e-mail presumido e WhatsApp aceito', async () => {
            const { repo, partySent } = fake({
                rules: [receivable],
                titles: { '2026-11-15': [title()] },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent.map(s => s.channel)).toEqual(['EMAIL', 'WHATSAPP']);
            expect(partySent[0]).toMatchObject({
                partyId: 'p1',
                type: 'RECEIVABLE_DUE',
                eventId: 't1:BEFORE:3:p1',
                title: 'Conta a receber vence em 3 dias',
            });
        });

        it('sem telefone envia só por e-mail', async () => {
            const { repo, partySent } = fake({
                rules: [receivable],
                titles: { '2026-11-15': [title({ party: party({ phone: '' }) })] },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent.map(s => s.channel)).toEqual(['EMAIL']);
        });

        it('WhatsApp aguardando resposta não recebe', async () => {
            const { repo, partySent } = fake({
                rules: [receivable],
                titles: {
                    '2026-11-15': [title({ party: party({ whatsappConsent: 'PENDING' }) })],
                },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent.map(s => s.channel)).toEqual(['EMAIL']);
        });

        it('sem nenhum canal permitido grava um envio "Sem canal", sem erro', async () => {
            const { repo, partySent } = fake({
                rules: [receivable],
                titles: {
                    '2026-11-15': [
                        title({
                            party: party({
                                emailConsent: 'OPTED_OUT',
                                whatsappConsent: 'REFUSED',
                            }),
                        }),
                    ],
                },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent).toHaveLength(1);
            expect(partySent[0]).toMatchObject({ noChannel: true, channel: 'EMAIL' });
        });

        it('contraparte sem e-mail nem telefone também fica "Sem canal"', async () => {
            const { repo, partySent } = fake({
                rules: [receivable],
                titles: { '2026-11-15': [title({ party: party({ email: '', phone: '' }) })] },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent).toEqual([expect.objectContaining({ noChannel: true })]);
        });

        it('depois do vencimento usa o tipo e o texto de atraso', async () => {
            const { repo, partySent } = fake({
                rules: [{ ...receivable, timing: 'AFTER', days: 3 }],
                titles: { '2026-11-09': [title({ expirationDate: day('2026-11-09') })] },
            });
            await new ReminderSchedulerService(repo).run(NOW);
            expect(partySent[0]).toMatchObject({
                type: 'RECEIVABLE_OVERDUE',
                title: 'Conta a receber venceu há 3 dias',
            });
        });

        it('rodar duas vezes não duplica', async () => {
            const { repo } = fake({ rules: [receivable], titles: { '2026-11-15': [title()] } });
            const service = new ReminderSchedulerService(repo);
            expect((await service.run(NOW)).created).toBe(2);
            expect((await service.run(NOW)).created).toBe(0);
        });
    });
});
