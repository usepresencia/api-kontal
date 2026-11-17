import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import type { NotificationType } from '@/domain/notifications/notification.repository.interface.js';

const labels: Record<NotificationType, [category: string, status: string]> = {
    INFO: ['ATUALIZAÇÃO', 'DISPONÍVEL'],
    INVITATION_RECEIVED: ['CONVITE', 'PENDENTE'],
    INVITATION_ACCEPTED: ['CONVITE', 'ACEITO'],
    PAYABLE_DUE: ['CONTA A PAGAR', 'A VENCER'],
    PAYABLE_OVERDUE: ['CONTA A PAGAR', 'EM ATRASO'],
    RECEIVABLE_DUE: ['CONTA A RECEBER', 'A VENCER'],
    RECEIVABLE_OVERDUE: ['CONTA A RECEBER', 'EM ATRASO'],
    PAYABLE_CREATED: ['CONTA A PAGAR', 'CADASTRADA'],
    PAYABLE_PAID: ['CONTA A PAGAR', 'PAGA'],
    RECEIVABLE_CREATED: ['CONTA A RECEBER', 'CADASTRADA'],
    RECEIVABLE_RECEIVED: ['CONTA A RECEBER', 'RECEBIDA'],
    SETTLEMENT_PENDING: ['RECEBIMENTO', 'BAIXA PENDENTE'],
    CONSENT_REQUEST: ['CONSENTIMENTO', 'PENDENTE'],
};

export function notificationEmailVariables(
    row: MessageDelivery,
    recipient: { name: string; actionUrl: string; actionText: string; preferencesUrl: string },
): Record<string, string> {
    const [category, status] = labels[row.type];
    return {
        titulo_email: row.title,
        preheader: row.description,
        categoria_notificacao: category,
        id_notificacao: row.id,
        titulo_notificacao: row.title,
        resumo_notificacao: row.description,
        status_notificacao: status,
        nome: recipient.name,
        mensagem: row.description,
        titulo_detalhes: 'DETALHES DA ATUALIZAÇÃO',
        detalhes: row.description,
        url_acao: recipient.actionUrl,
        texto_botao: recipient.actionText,
        url_preferencias: recipient.preferencesUrl,
        ano: new Intl.DateTimeFormat('pt-BR', {
            year: 'numeric',
            timeZone: 'America/Sao_Paulo',
        }).format(new Date()),
    };
}
