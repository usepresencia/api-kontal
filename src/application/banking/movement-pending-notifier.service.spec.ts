import type { BankMovementRecord } from '@/domain/banking/bank-movement.js';
import { MovementPendingNotifier } from './movement-pending-notifier.service.js';

const now = new Date('2026-12-07T09:00:00.000Z');

const movement = (patch: Partial<BankMovementRecord> = {}): BankMovementRecord =>
    ({
        id: 'm1',
        companyId: 'c1',
        amount: 15000,
        status: 'PENDING',
        direction: 'IN',
        pendingReason: 'PAYER_UNKNOWN',
        counterparty: { name: 'Maria', document: null },
        ...patch,
    }) as BankMovementRecord;

function setup(
    due: BankMovementRecord[] = [],
    enqueue = vi.fn((_input: { eventId: string }) => Promise.resolve(1)),
) {
    const schedule = { ownerIds: vi.fn(() => Promise.resolve(['u1', 'u2'])), enqueue };
    const movements = {
        listDueForReminder: vi.fn(() => Promise.resolve(due)),
        markNotified: vi.fn(() => Promise.resolve()),
    };
    const notifier = new MovementPendingNotifier(schedule as never, movements as never);
    return { notifier, schedule, movements };
}

describe('MovementPendingNotifier', () => {
    it('avisa cada dono, sem título, com o motivo em português e marca o aviso', async () => {
        const { notifier, schedule, movements } = setup();
        await notifier.notify(movement(), now);
        expect(schedule.enqueue).toHaveBeenCalledTimes(2);
        expect(schedule.enqueue).toHaveBeenCalledWith({
            companyId: 'c1',
            userId: 'u1',
            type: 'MOVEMENT_PENDING',
            title: 'Movimentação do banco aguardando decisão',
            description: 'Maria · R$ 150,00 · pagador não encontrado no cadastro',
            eventId: 'movement-pending:m1:2026-12-07:u1',
            amount: 150,
        });
        expect(movements.markNotified).toHaveBeenCalledWith('m1', now);
    });

    it('sem nome da contraparte usa "Pagador não identificado"', async () => {
        const { notifier, schedule } = setup();
        await notifier.notify(movement({ counterparty: { name: null, document: null } }), now);
        expect(schedule.enqueue).toHaveBeenCalledWith(
            expect.objectContaining({
                description: expect.stringMatching(/^Pagador não identificado · R\$ 150,00/),
            }),
        );
    });

    it('chamar duas vezes no mesmo dia gera o mesmo eventId', async () => {
        const { notifier, schedule } = setup();
        await notifier.notify(movement(), now);
        await notifier.notify(movement(), new Date('2026-12-07T20:00:00.000Z'));
        const ids = schedule.enqueue.mock.calls.map(
            call => (call[0] as { eventId: string }).eventId,
        );
        expect(ids[0]).toBe(ids[2]);
    });

    it('remind reavisa as devolvidas pelo repositório com o limite de 24 horas', async () => {
        const { notifier, schedule, movements } = setup([movement(), movement({ id: 'm2' })]);
        expect(await notifier.remind(now)).toBe(2);
        expect(movements.listDueForReminder).toHaveBeenCalledWith(
            new Date('2026-12-06T09:00:00.000Z'),
        );
        expect(schedule.enqueue).toHaveBeenCalledTimes(4);
        expect(movements.markNotified).toHaveBeenCalledTimes(2);
    });

    it('falha ao avisar não propaga nem marca o aviso', async () => {
        const { notifier, movements } = setup(
            [],
            vi.fn(() => Promise.reject(new Error('fila'))),
        );
        await expect(notifier.notify(movement(), now)).resolves.toBeUndefined();
        expect(movements.markNotified).not.toHaveBeenCalled();
    });

    it('saída fala em favorecido', async () => {
        const { notifier, schedule } = setup();
        await notifier.notify(
            movement({ direction: 'OUT', counterparty: { name: null, document: null } }),
            now,
        );
        expect(schedule.enqueue).toHaveBeenCalledWith(
            expect.objectContaining({
                description:
                    'Favorecido não identificado · R$ 150,00 · favorecido não encontrado no cadastro',
            }),
        );
    });

    it.each([
        ['TRANSFER_ACCOUNT_NEEDED' as const, 'transferência: escolha a conta do outro lado'],
        ['REFUND' as const, 'estorno ou devolução: decida o que fazer'],
    ])('o motivo %s sai em português no aviso', async (pendingReason, text) => {
        const { notifier, schedule } = setup();
        await notifier.notify(movement({ pendingReason }), now);
        expect(schedule.enqueue).toHaveBeenCalledWith(
            expect.objectContaining({ description: expect.stringContaining(text) }),
        );
    });
});
