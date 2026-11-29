import { describe, expect, it, vi } from 'vitest';
import type {
    IReminderDeliveryReadRepository,
    ReminderDeliveryRow,
} from '@/domain/reminders/reminder-delivery.read-repository.interface.js';
import { ListReminderDeliveriesService } from './list-reminder-deliveries.service.js';

const row = (partial: Partial<ReminderDeliveryRow>): ReminderDeliveryRow => ({
    id: 'd1',
    eventId: 't1:BEFORE:3:u1',
    type: 'PAYABLE_DUE',
    channel: 'WHATSAPP',
    status: 'SENT',
    titleDescription: 'Aluguel do escritório',
    recipientName: 'Cesar Pisa',
    failureReason: null,
    createdAt: new Date('2026-11-12T11:00:00.000Z'),
    availableAt: new Date('2026-11-12T11:00:00.000Z'),
    ...partial,
});

function serviceWith(rows: ReminderDeliveryRow[]) {
    const list = vi.fn<IReminderDeliveryReadRepository['list']>(async (_c, _s, request) => ({
        items: rows,
        page: request.page,
        pageSize: request.pageSize,
        total: rows.length,
    }));
    return { service: new ListReminderDeliveriesService({ list }), list };
}

describe('ListReminderDeliveriesService', () => {
    it('mapeia o item com tipo, momento, dias e destinatário', async () => {
        const { service } = serviceWith([row({})]);
        const page = await service.list('c1', null, { page: 1, pageSize: 10 });
        expect(page.items[0]).toEqual({
            id: 'd1',
            titleDescription: 'Aluguel do escritório',
            kind: 'PAYABLE',
            timing: 'BEFORE',
            days: 3,
            label: 'Conta a pagar · vence em 3 dias',
            recipientLabel: 'Cesar Pisa',
            failureReason: null,
            channel: 'WHATSAPP',
            status: 'SENT',
            at: new Date('2026-11-12T11:00:00.000Z'),
        });
    });

    it.each([
        ['PENDING', 'SCHEDULED'],
        ['SENDING', 'SCHEDULED'],
        ['RETRYING', 'SCHEDULED'],
        ['SENT', 'SENT'],
        ['CANCELLED', 'CANCELLED'],
        ['FAILED', 'FAILED'],
        ['NO_CHANNEL', 'NO_CHANNEL'],
    ])('traduz %s para %s', async (raw, expected) => {
        const { service } = serviceWith([row({ status: raw })]);
        const page = await service.list('c1', null, { page: 1, pageSize: 10 });
        expect(page.items[0].status).toBe(expected);
    });

    it('usa o horário agendado para o que ainda não saiu', async () => {
        const later = new Date('2026-11-13T11:00:00.000Z');
        const { service } = serviceWith([row({ status: 'PENDING', availableAt: later })]);
        expect((await service.list('c1', null, { page: 1, pageSize: 10 })).items[0].at).toEqual(
            later,
        );
    });

    it('lê o tipo de recebimento e o atraso a partir do tipo e do eventId', async () => {
        const { service } = serviceWith([
            row({ type: 'RECEIVABLE_OVERDUE', eventId: 't2:AFTER:7:p1' }),
        ]);
        const item = (await service.list('c1', null, { page: 1, pageSize: 10 })).items[0];
        expect(item).toMatchObject({ kind: 'RECEIVABLE', timing: 'AFTER', days: 7 });
    });

    it.each([
        ['RECEIVABLE_DUE', 't:ON_DUE:0:p', 'Conta a receber · vence hoje'],
        ['RECEIVABLE_OVERDUE', 't:AFTER:1:p', 'Conta a receber · venceu há 1 dia'],
        ['RECEIVABLE_CREATED', 't:CREATED:p', 'Conta a receber · título criado'],
        ['PAYABLE_PAID', 't:SETTLED:e:u', 'Conta a pagar · pagamento confirmado'],
        ['RECEIVABLE_RECEIVED', 't:SETTLED:e:p', 'Conta a receber · recebimento confirmado'],
    ])('rotula %s', async (type, eventId, label) => {
        const { service } = serviceWith([row({ type, eventId })]);
        expect((await service.list('c1', null, { page: 1, pageSize: 10 })).items[0].label).toBe(
            label,
        );
    });

    it('pedido de consentimento não tem tipo de conta', async () => {
        const { service } = serviceWith([row({ type: 'CONSENT_REQUEST', eventId: 'consent:p:1' })]);
        expect((await service.list('c1', null, { page: 1, pageSize: 10 })).items[0]).toMatchObject({
            kind: null,
            timing: null,
            days: null,
            label: 'Pedido de consentimento',
        });
    });

    it('aviso de movimentação não tem momento nem dias', async () => {
        const { service } = serviceWith([
            row({ type: 'RECEIVABLE_CREATED', eventId: 't:CREATED:p' }),
        ]);
        expect((await service.list('c1', null, { page: 1, pageSize: 10 })).items[0]).toMatchObject({
            kind: 'RECEIVABLE',
            timing: null,
            days: null,
        });
    });

    it('devolve o motivo da falha', async () => {
        const { service } = serviceWith([
            row({ status: 'FAILED', failureReason: 'O template x usa o link de pagamento.' }),
        ]);
        expect(
            (await service.list('c1', null, { page: 1, pageSize: 10 })).items[0].failureReason,
        ).toBe('O template x usa o link de pagamento.');
    });

    it('repassa a empresa, o filtro e a paginação ao repositório', async () => {
        const { service, list } = serviceWith([]);
        await service.list('c1', 'SCHEDULED', { page: 2, pageSize: 5 });
        expect(list).toHaveBeenCalledWith('c1', 'SCHEDULED', { page: 2, pageSize: 5 });
    });
});
