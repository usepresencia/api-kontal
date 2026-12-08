import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasReconcilerService } from '@/application/asaas/asaas-reconciler.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
import { BankFeeBacklog } from '@/application/banking/bank-fee-backlog.service.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import { ReminderSchedulerService } from '@/application/reminders/reminder-scheduler.service.js';
import {
    ASAAS_EVENT_JOB,
    ASAAS_RECONCILE_JOB,
    DELIVER_JOB,
    REMINDERS_JOB,
} from './message-jobs.js';

const eventData = z.object({ eventRowId: z.uuid() });
const deliveryData = z.object({ deliveryId: z.uuid() });

/** Executa cada tipo de job da fila de mensagens. */
@Injectable()
export class MessageJobHandler {
    constructor(
        private readonly delivery: MessageDeliveryService,
        private readonly reminders: ReminderSchedulerService,
        private readonly asaasEvents: AsaasEventProcessor,
        private readonly asaasReconciler: AsaasReconcilerService,
        private readonly settlementReminders: SettlementPendingNotifierService,
        private readonly bankSync: BankSyncService,
        private readonly movementReminders: MovementPendingNotifier,
        private readonly feeBacklog: BankFeeBacklog,
    ) {}

    /**
     * Executa o job pelo nome.
     * @throws Error quando os dados do job não têm o formato esperado
     */
    async handle(job: { name: string; data: unknown }): Promise<void> {
        if (job.name === REMINDERS_JOB) {
            await this.reminders.run(new Date());
            return;
        }
        if (job.name === ASAAS_RECONCILE_JOB) {
            await this.asaasReconciler.run(new Date());
            await this.bankSync.run(new Date());
            await this.feeBacklog.reprocessAll();
            await this.settlementReminders.remind(new Date());
            await this.movementReminders.remind(new Date());
            return;
        }
        if (job.name === ASAAS_EVENT_JOB) {
            const event = eventData.safeParse(job.data);
            if (!event.success) throw new Error('Evento inválido.');
            await this.asaasEvents.process(event.data.eventRowId);
            return;
        }
        const parsed = deliveryData.safeParse(job.data);
        if (job.name !== DELIVER_JOB || !parsed.success) throw new Error('Mensagem inválida.');
        await this.delivery.deliver(parsed.data.deliveryId);
    }
}
