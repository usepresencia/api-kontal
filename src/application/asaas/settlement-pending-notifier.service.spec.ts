import type {
    IPendingSettlementRepository,
    PendingSettlementRecord,
} from '@/domain/asaas/pending-settlement.repository.interface.js';
import type { IReminderScheduleRepository } from '@/domain/reminders/reminder-schedule.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { SettlementPendingNotifierService } from './settlement-pending-notifier.service.js';

const now = new Date('2026-11-15T09:00:00.000Z');
const record = (id: string, lastNotifiedAt: Date | null): PendingSettlementRecord => ({
    id,
    companyId: 'c1',
    chargeId: 'ch',
    titleId: 't1',
    reason: 'MISSING_ROLE',
    missingRole: 'interestIncome',
    status: 'OPEN',
    payload: {
        principal: 100000,
        interest: 2500,
        fine: 0,
        discount: 0,
        paidAt: '2026-11-14T00:00:00.000Z',
        method: 'PIX',
        message: 'Falta a conta de juros',
    },
    lastNotifiedAt,
    createdAt: new Date('2026-11-13T00:00:00Z'),
});

function setup(due: PendingSettlementRecord[] = []) {
    const schedule = {
        ownerIds: vi.fn(async () => ['u1', 'u2']),
        enqueue: vi.fn(async () => 1),
    } as unknown as IReminderScheduleRepository;
    const titles = {
        find: vi.fn(async () => ({
            title: { description: 'Mensalidade', expirationDate: new Date('2026-11-10T00:00:00Z') },
        })),
    } as unknown as ITitleReadRepository;
    const pendings = {
        listDueForReminder: vi.fn(async () => due),
        markNotified: vi.fn(),
    } as unknown as IPendingSettlementRepository;
    return {
        service: new SettlementPendingNotifierService(schedule, titles, pendings),
        schedule,
        pendings,
    };
}

describe('SettlementPendingNotifierService', () => {
    it('avisa cada dono com um id por pendência, dia e usuário, e liga ao título', async () => {
        const { service, schedule } = setup();
        await service.notify(record('p1', null), now);
        const calls = vi.mocked(schedule.enqueue).mock.calls.map(call => call[0]);
        expect(calls.map(call => call.eventId)).toEqual([
            'settlement-pending:p1:2026-11-15:u1',
            'settlement-pending:p1:2026-11-15:u2',
        ]);
        expect(calls[0]).toMatchObject({
            type: 'SETTLEMENT_PENDING',
            titleId: 't1',
            amount: 1025,
        });
    });

    it('reaviso diário só das pendências nunca avisadas ou avisadas há mais de 24 horas', async () => {
        const { service, schedule, pendings } = setup([
            record('p1', null),
            record('p2', new Date('2026-11-14T08:00:00Z')),
        ]);
        await expect(service.remind(now)).resolves.toBe(2);
        expect(pendings.listDueForReminder).toHaveBeenCalledWith(
            new Date('2026-11-14T09:00:00.000Z'),
        );
        expect(schedule.enqueue).toHaveBeenCalledTimes(4);
        expect(pendings.markNotified).toHaveBeenCalledTimes(2);
    });
});
