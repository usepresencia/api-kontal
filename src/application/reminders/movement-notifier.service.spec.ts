import { describe, expect, it, vi } from 'vitest';
import type { EventRule } from '@/domain/reminders/event-rule.repository.interface.js';
import type { IEventRuleRepository } from '@/domain/reminders/event-rule.repository.interface.js';
import type {
    EventTitle,
    IReminderScheduleRepository,
    PartyReminderEnqueueInput,
    ReminderEnqueueInput,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';
import { MovementNotifierService } from './movement-notifier.service.js';

const due = new Date('2026-11-20T00:00:00.000Z');
const paidAt = new Date('2026-11-13T00:00:00.000Z');

const title = (partial: Partial<EventTitle> = {}): EventTitle => ({
    id: 't1',
    companyId: 'c1',
    kind: 'PAYABLE',
    description: 'Aluguel',
    amount: 4800,
    expirationDate: due,
    partyId: 'p1',
    party: {
        id: 'p1',
        name: 'Imobiliária',
        email: 'fin@imob.example',
        phone: '(11) 98888-7777',
        emailConsent: null,
        whatsappConsent: 'ACCEPTED',
    },
    ...partial,
});

function setup(options: {
    title?: EventTitle | null;
    rule?: Partial<EventRule> | null;
    owners?: string[];
    fail?: boolean;
}) {
    const owners: ReminderEnqueueInput[] = [];
    const parties: PartyReminderEnqueueInput[] = [];
    const rules: IEventRuleRepository = {
        list: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
        find: vi.fn(async (_c, kind, event) =>
            options.rule === null
                ? null
                : ({
                      id: 'rule-1',
                      companyId: 'c1',
                      kind,
                      event,
                      isActive: true,
                      templateId: null,
                      ...options.rule,
                  } as EventRule),
        ),
    };
    const schedule = {
        titleForEvent: vi.fn(async () => {
            if (options.fail) throw new Error('banco fora do ar');
            return options.title === undefined ? title() : options.title;
        }),
        ownerIds: vi.fn(async () => options.owners ?? ['u1', 'u2']),
        enqueue: vi.fn(async (input: ReminderEnqueueInput) => (owners.push(input), 1)),
        enqueueForParty: vi.fn(
            async (input: PartyReminderEnqueueInput) => (parties.push(input), 1),
        ),
        activeRules: vi.fn(),
        dueTitles: vi.fn(),
    } as unknown as IReminderScheduleRepository;
    return { service: new MovementNotifierService(rules, schedule), owners, parties, schedule };
}

describe('MovementNotifierService', () => {
    it('conta a pagar criada avisa cada dono, com a regra padrão ligada', async () => {
        const { service, owners } = setup({ rule: null });
        await service.titleCreated('c1', 't1');
        expect(owners.map(o => o.eventId)).toEqual(['t1:CREATED:u1', 't1:CREATED:u2']);
        expect(owners[0]).toMatchObject({
            type: 'PAYABLE_CREATED',
            title: 'Nova conta a pagar criada',
            titleId: 't1',
            expirationSnapshot: due,
            amount: 4800,
        });
        expect(owners[0].description).toContain('Aluguel');
    });

    it('conta a pagar leva o template da regra até a entrega do dono', async () => {
        const { service, owners } = setup({ rule: { templateId: 'template-9' } });
        await service.titleCreated('c1', 't1');
        expect(owners.map(o => o.templateId)).toEqual(['template-9', 'template-9']);
    });

    it('conta a receber criada não avisa com a regra padrão, que vem desligada', async () => {
        const { service, owners, parties } = setup({
            rule: null,
            title: title({ kind: 'RECEIVABLE' }),
        });
        await service.titleCreated('c1', 't1');
        expect(owners).toHaveLength(0);
        expect(parties).toHaveLength(0);
    });

    it('conta a receber criada avisa o cliente quando a empresa liga a regra', async () => {
        const { service, parties } = setup({
            rule: { isActive: true, templateId: 'tpl-7' },
            title: title({ kind: 'RECEIVABLE' }),
        });
        await service.titleCreated('c1', 't1');
        expect(parties.map(p => p.channel)).toEqual(['EMAIL', 'WHATSAPP']);
        expect(parties[0]).toMatchObject({
            partyId: 'p1',
            type: 'RECEIVABLE_CREATED',
            eventId: 't1:CREATED:p1',
            templateId: 'tpl-7',
            title: 'Nova conta a receber criada',
        });
    });

    it('recebimento confirmado usa o valor e a data do pagamento, por baixa', async () => {
        const { service, parties } = setup({ title: title({ kind: 'RECEIVABLE' }) });
        await service.titleSettled('c1', 't1', { entryId: 'e9', amount: 600, paidAt });
        expect(parties[0]).toMatchObject({
            type: 'RECEIVABLE_RECEIVED',
            eventId: 't1:SETTLED:e9:p1',
            amount: 600,
            expirationSnapshot: paidAt,
            title: 'Recebimento confirmado',
        });
    });

    it('pagamento realizado avisa os donos', async () => {
        const { service, owners } = setup({ rule: null });
        await service.titleSettled('c1', 't1', { entryId: 'e9', amount: 4800, paidAt });
        expect(owners[0]).toMatchObject({
            type: 'PAYABLE_PAID',
            eventId: 't1:SETTLED:e9:u1',
            title: 'Pagamento realizado',
        });
    });

    it('regra desligada pela empresa não avisa ninguém', async () => {
        const { service, owners, parties } = setup({ rule: { isActive: false } });
        await service.titleCreated('c1', 't1');
        expect(owners).toHaveLength(0);
        expect(parties).toHaveLength(0);
    });

    it('cliente sem canal permitido gera um registro "Sem canal"', async () => {
        const { service, parties } = setup({
            rule: { isActive: true },
            title: title({
                kind: 'RECEIVABLE',
                party: {
                    id: 'p1',
                    name: 'X',
                    email: '',
                    phone: '',
                    emailConsent: null,
                    whatsappConsent: null,
                },
            }),
        });
        await service.titleCreated('c1', 't1');
        expect(parties).toEqual([expect.objectContaining({ noChannel: true })]);
    });

    it('título inexistente não avisa e não dá erro', async () => {
        const { service, owners } = setup({ title: null });
        await expect(service.titleCreated('c1', 't1')).resolves.toBeUndefined();
        expect(owners).toHaveLength(0);
    });

    it('uma falha interna nunca chega a quem criou o título ou registrou a baixa', async () => {
        const { service } = setup({ fail: true });
        await expect(service.titleCreated('c1', 't1')).resolves.toBeUndefined();
        await expect(
            service.titleSettled('c1', 't1', { entryId: 'e1', amount: 1, paidAt }),
        ).resolves.toBeUndefined();
    });
});
