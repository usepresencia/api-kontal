import { MessageJobHandler } from './message-job.handler.js';
import { ASAAS_RECONCILE_JOB } from './message-jobs.js';

describe('MessageJobHandler', () => {
    it('a conferência do Asaas sincroniza o extrato e depois reprocessa tarifas e reavisa as pendências', async () => {
        const order: string[] = [];
        const step = (name: string) => ({ run: vi.fn(async () => void order.push(name)) });
        const remind = (name: string) => ({ remind: vi.fn(async () => void order.push(name)) });
        const handler = new MessageJobHandler(
            {} as never,
            {} as never,
            {} as never,
            step('conferência') as never,
            remind('baixas') as never,
            step('extrato') as never,
            remind('movimentações') as never,
            { reprocessAll: vi.fn(async () => void order.push('tarifas')) } as never,
        );
        await handler.handle({ name: ASAAS_RECONCILE_JOB, data: {} } as never);
        expect(order).toEqual(['conferência', 'extrato', 'tarifas', 'baixas', 'movimentações']);
    });
});
