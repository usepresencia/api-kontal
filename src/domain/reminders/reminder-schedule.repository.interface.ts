import type { ConsentStatus } from '@/domain/consent/party-consent.js';
import type { ReminderKind, ReminderRule } from './reminder-rule.repository.interface.js';

export interface DueParty {
    id: string;
    name: string;
    email: string;
    phone: string;
    /** `null` quando não há registro: e-mail é presumido ativo. */
    emailConsent: ConsentStatus | null;
    whatsappConsent: ConsentStatus | null;
}

export interface DueTitle {
    id: string;
    companyId: string;
    description: string;
    amount: number;
    expirationDate: Date;
    partyId: string;
    party: DueParty;
}

export interface EventTitle extends DueTitle {
    kind: ReminderKind;
}

export interface PartyReminderEnqueueInput {
    companyId: string;
    partyId: string;
    channel: 'EMAIL' | 'WHATSAPP';
    /** Nenhum canal permitido: grava um único registro "Sem canal" para o histórico. */
    noChannel?: boolean;
    type: 'RECEIVABLE_DUE' | 'RECEIVABLE_OVERDUE' | 'RECEIVABLE_CREATED' | 'RECEIVABLE_RECEIVED';
    title: string;
    description: string;
    eventId: string;
    titleId: string;
    ruleId?: string;
    /** Template escolhido para este aviso (regras de evento). */
    templateId?: string | null;
    /** Valor da movimentação, quando difere do valor do título. */
    amount?: number;
    expirationSnapshot: Date;
}

export interface ReminderEnqueueInput {
    companyId: string;
    userId: string;
    type:
        | 'PAYABLE_DUE'
        | 'PAYABLE_OVERDUE'
        | 'PAYABLE_CREATED'
        | 'PAYABLE_PAID'
        | 'SETTLEMENT_PENDING'
        | 'MOVEMENT_PENDING';
    title: string;
    description: string;
    eventId: string;
    /** Ausente nos avisos que não falam de um título, como a movimentação pendente do banco. */
    titleId?: string;
    ruleId?: string;
    templateId?: string | null;
    amount?: number;
    expirationSnapshot?: Date;
}

export interface IReminderScheduleRepository {
    /** Regras ativas de empresas ativas. */
    activeRules(): Promise<ReminderRule[]>;
    /**
     * Títulos em aberto do tipo com o vencimento informado.
     * Com `createdBefore`, só os que já existiam antes desse instante.
     */
    dueTitles(
        companyId: string,
        kind: ReminderKind,
        expirationDate: Date,
        createdBefore?: Date,
    ): Promise<DueTitle[]>;
    /** Título e contraparte de um aviso de movimentação, qualquer que seja o status. */
    titleForEvent(companyId: string, titleId: string): Promise<EventTitle | null>;
    /** Usuários proprietários ativos da empresa. */
    ownerIds(companyId: string): Promise<string[]>;
    /** Cria a notificação no app e as entregas por canal; devolve quantas entregas são novas. */
    enqueue(input: ReminderEnqueueInput): Promise<number>;
    /** Cria uma entrega para a contraparte; devolve quantas são novas. */
    enqueueForParty(input: PartyReminderEnqueueInput): Promise<number>;
}

export const REMINDER_SCHEDULE_REPOSITORY = Symbol('IReminderScheduleRepository');
