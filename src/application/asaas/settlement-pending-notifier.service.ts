import { Inject, Injectable } from '@nestjs/common';
import type { PendingSettlementRecord } from '@/domain/asaas/pending-settlement.repository.interface.js';
import {
    REMINDER_SCHEDULE_REPOSITORY,
    type IReminderScheduleRepository,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';
import type { ITitleReadRepository } from '@/domain/repositories/title-read.repository.interface.js';
import { TITLE_READ_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

/** Avisa o dono, pelos canais que ele configurou, de que um recebimento do Asaas aguarda correção. */
@Injectable()
export class SettlementPendingNotifierService {
    constructor(
        @Inject(REMINDER_SCHEDULE_REPOSITORY)
        private readonly schedule: IReminderScheduleRepository,
        @Inject(TITLE_READ_REPOSITORY) private readonly titles: ITitleReadRepository,
    ) {}

    /** Um aviso por dono por dia: repetir no mesmo dia não duplica. */
    async notify(pending: PendingSettlementRecord, now = new Date()): Promise<void> {
        const view = await this.titles.find(pending.companyId, pending.titleId);
        if (!view) return;
        const day = now.toISOString().slice(0, 10);
        const amount = (pending.payload.principal + pending.payload.interest) / 100;
        for (const userId of await this.schedule.ownerIds(pending.companyId))
            await this.schedule.enqueue({
                companyId: pending.companyId,
                userId,
                type: 'SETTLEMENT_PENDING',
                title: 'Recebimento do Asaas aguardando correção',
                description: `${view.title.description} · R$ ${money.format(amount)} · ${pending.payload.message}`,
                eventId: `settlement-pending:${pending.id}:${day}:${userId}`,
                titleId: pending.titleId,
                amount,
                expirationSnapshot: view.title.expirationDate,
            });
    }
}
