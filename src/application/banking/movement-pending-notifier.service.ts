import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BankMovementRecord, PendingReason } from '@/domain/banking/bank-movement.js';
import {
    BANK_MOVEMENT_REPOSITORY,
    type IBankMovementRepository,
} from '@/domain/banking/bank-movement.repository.interface.js';
import {
    REMINDER_SCHEDULE_REPOSITORY,
    type IReminderScheduleRepository,
} from '@/domain/reminders/reminder-schedule.repository.interface.js';
import { toReais } from '@/domain/money.js';

const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });
const REMIND_AFTER_MS = 24 * 3_600_000;

const REASON_TEXT: Record<PendingReason, string> = {
    UNSUPPORTED_KIND: 'tipo de movimentação não tratado automaticamente',
    PAYER_UNKNOWN: 'pagador não encontrado no cadastro',
    NO_MATCH: 'nenhum título em aberto com esse valor',
    AMBIGUOUS: 'mais de um título em aberto com esse valor',
    PERIOD_CLOSED: 'o período contábil está fechado',
    SETTLEMENT_BLOCKED: 'a baixa foi recusada',
    NO_DEFAULT_PRESET: 'o pagador não tem histórico padrão',
    FEE_ACCOUNT_MISSING: 'a conta de tarifas não está configurada',
    TRANSFER_ACCOUNT_NEEDED: 'transferência: escolha a conta do outro lado',
    REFUND: 'estorno ou devolução: decida o que fazer',
};

/** Avisa o dono, pelos canais que ele configurou, de que uma movimentação do banco aguarda decisão. */
@Injectable()
export class MovementPendingNotifier {
    private readonly logger = new Logger(MovementPendingNotifier.name);

    constructor(
        @Inject(REMINDER_SCHEDULE_REPOSITORY)
        private readonly schedule: IReminderScheduleRepository,
        @Inject(BANK_MOVEMENT_REPOSITORY) private readonly movements: IBankMovementRepository,
    ) {}

    /** Reavisa as pendências que o dono não recebeu nas últimas 24 horas; devolve quantas. */
    async remind(now: Date): Promise<number> {
        const due = await this.movements.listDueForReminder(
            new Date(now.getTime() - REMIND_AFTER_MS),
        );
        for (const movement of due) await this.notify(movement, now);
        return due.length;
    }

    /**
     * Um aviso por dono por dia: repetir no mesmo dia não duplica. Marca o momento do aviso e
     * nunca propaga falha, para o destino da movimentação não depender do aviso.
     */
    async notify(movement: BankMovementRecord, now = new Date()): Promise<void> {
        try {
            const day = now.toISOString().slice(0, 10);
            const outgoing = movement.direction === 'OUT';
            const payer =
                movement.counterparty.name ??
                (outgoing ? 'Favorecido não identificado' : 'Pagador não identificado');
            const reason = movement.pendingReason
                ? outgoing && movement.pendingReason === 'PAYER_UNKNOWN'
                    ? 'favorecido não encontrado no cadastro'
                    : REASON_TEXT[movement.pendingReason]
                : null;
            for (const userId of await this.schedule.ownerIds(movement.companyId))
                await this.schedule.enqueue({
                    companyId: movement.companyId,
                    userId,
                    type: 'MOVEMENT_PENDING',
                    title: 'Movimentação do banco aguardando decisão',
                    description: [payer, `R$ ${money.format(toReais(movement.amount))}`, reason]
                        .filter(Boolean)
                        .join(' · '),
                    eventId: `movement-pending:${movement.id}:${day}:${userId}`,
                    amount: toReais(movement.amount),
                });
            await this.movements.markNotified(movement.id, now);
        } catch {
            this.logger.warn('Não foi possível avisar o dono da movimentação pendente.');
        }
    }
}
