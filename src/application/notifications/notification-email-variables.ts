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
    MOVEMENT_PENDING: ['MOVIMENTAÇÃO', 'PENDENTE'],
    CONSENT_REQUEST: ['CONSENTIMENTO', 'PENDENTE'],
};

/** Escapa o texto que vai dentro do HTML do e-mail: cadastros de usuários não podem injetar marcação. */
function escapeHtml(text: string): string {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

const SAO_PAULO = 'America/Sao_Paulo';
const MORNING_START = 6 * 60;
const MORNING_END = 12 * 60;
const AFTERNOON_END = 19 * 60;

/** Bom dia das 06:00 às 12:00, boa tarde das 12:01 às 19:00 e boa noite no resto, em Brasília. */
export function greetingFor(now: Date): string {
    const parts = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: SAO_PAULO,
    }).formatToParts(now);
    const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
    const minutes = part('hour') * 60 + part('minute');
    if (minutes >= MORNING_START && minutes <= MORNING_END) return 'Bom dia';
    return minutes > MORNING_END && minutes <= AFTERNOON_END ? 'Boa tarde' : 'Boa noite';
}

/** Quem recebe o e-mail: um membro da empresa ou o cliente dela. */
type EmailAudience = 'member' | 'client';

interface EmailRecipient {
    name: string;
    audience: EmailAudience;
    actionUrl: string;
    actionText: string;
    preferencesUrl: string;
}

type Detail = [label: string, value: string];

/** Textos do aviso: o resumo do topo, a mensagem, os detalhes e a prévia da caixa de entrada. */
interface Copy {
    resumo: string;
    mensagem: string;
    tituloDetalhes: string;
    /** Pares rótulo e valor do card de detalhes, na ordem em que aparecem. */
    detalhes: Detail[];
    preheader: string;
}

const DAY_MS = 86_400_000;
const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });
const brl = (value: number) => `R$ ${money.format(value)}`;
const brDate = (date: Date) => {
    const iso = date.toISOString().slice(0, 10);
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};
/** Meia-noite UTC do dia de hoje em São Paulo, para comparar com as datas dos títulos. */
const todayInBrazil = (now: Date) =>
    new Date(
        `${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now)}T00:00:00.000Z`,
    );
const dias = (n: number) => `${n} dia${n === 1 ? '' : 's'}`;

/** "hoje", "amanhã (dd/mm/aaaa)" ou "em N dias (dd/mm/aaaa)". */
function dueIn(date: Date, now: Date): string {
    const days = Math.round((date.getTime() - todayInBrazil(now).getTime()) / DAY_MS);
    if (days <= 0) return 'hoje';
    return days === 1 ? `amanhã (${brDate(date)})` : `em ${dias(days)} (${brDate(date)})`;
}

/** "há N dias (dd/mm/aaaa)". */
function overdueSince(date: Date, now: Date): string {
    const days = Math.max(1, Math.round((todayInBrazil(now).getTime() - date.getTime()) / DAY_MS));
    return `há ${dias(days)} (${brDate(date)})`;
}

const EVENT_TYPES = new Set<NotificationType>([
    'PAYABLE_CREATED',
    'RECEIVABLE_CREATED',
    'PAYABLE_PAID',
    'RECEIVABLE_RECEIVED',
]);

/**
 * Como chamar o cliente ou fornecedor: a razão social, que diz quem é de fato; o apelido do
 * cadastro vai junto nos detalhes quando difere dela.
 */
export function partyDisplay(title: {
    partyName: string | null;
    partySocialReason: string | null;
}) {
    const name = title.partyName?.trim() || null;
    const legal = title.partySocialReason?.trim() || null;
    const main = legal ?? name;
    if (!main) return { main: null, detail: null };
    return { main, detail: name && name !== main ? `${main} (${name})` : main };
}

/** Texto genérico para avisos que não falam de um título. */
function genericCopy(row: MessageDelivery): Copy {
    return {
        resumo: row.description,
        mensagem: row.description,
        tituloDetalhes: 'DETALHES',
        detalhes: [['Empresa', row.company.name]],
        preheader: row.description,
    };
}

/** Texto do aviso de título, para o membro da empresa. */
function memberCopy(row: MessageDelivery, now: Date): Copy {
    const title = row.titleRecord!;
    const payable = row.type.startsWith('PAYABLE');
    const value = brl(row.amount ?? title.amount);
    const shown = partyDisplay(title);
    const party = shown.main ?? (payable ? 'o fornecedor' : 'o cliente');
    const due = title.expirationDate;
    const eventDate =
        EVENT_TYPES.has(row.type) && row.expirationSnapshot ? row.expirationSnapshot : due;
    const partyLine: Detail[] = shown.detail
        ? [[payable ? 'Fornecedor' : 'Cliente', shown.detail]]
        : [];
    const details = (dateLabel: string, date: Date): Detail[] => [
        ...partyLine,
        ['Valor', value],
        [dateLabel, brDate(date)],
        ['Empresa', row.company.name],
    ];
    const base = { tituloDetalhes: 'DETALHES DO TÍTULO', detalhes: details('Vencimento', due) };
    switch (row.type) {
        case 'PAYABLE_DUE':
            return {
                ...base,
                resumo: `${title.description} vence em ${brDate(due)}.`,
                mensagem: `Passando para lembrar: a conta de ${value} com ${party} vence ${dueIn(due, now)}. Se o pagamento já está programado, pode ficar tranquilo. Se ainda não, dá tempo de resolver pelo Kontal.`,
                preheader: `${value} com ${party} vence ${dueIn(due, now)}.`,
            };
        case 'RECEIVABLE_DUE':
            return {
                ...base,
                resumo: `${title.description} vence em ${brDate(due)}.`,
                mensagem: `O recebimento de ${value} de ${party} está previsto para ${dueIn(due, now)}. Vale acompanhar para conferir se entrou certinho.`,
                preheader: `${value} de ${party} previsto para ${dueIn(due, now)}.`,
            };
        case 'PAYABLE_OVERDUE':
            return {
                ...base,
                resumo: `${title.description} venceu em ${brDate(due)}.`,
                mensagem: `A conta de ${value} com ${party} venceu ${overdueSince(due, now)} e ainda aparece em aberto. Se você já pagou, registre a baixa no Kontal para manter tudo em dia.`,
                preheader: `${value} com ${party} venceu ${overdueSince(due, now)}.`,
            };
        case 'RECEIVABLE_OVERDUE':
            return {
                ...base,
                resumo: `${title.description} venceu em ${brDate(due)}.`,
                mensagem: `O recebimento de ${value} de ${party} estava previsto para ${brDate(due)} e ainda não foi registrado. Talvez valha um contato com ${party}.`,
                preheader: `${value} de ${party} ainda não foi recebido.`,
            };
        case 'PAYABLE_CREATED':
        case 'RECEIVABLE_CREATED':
            return {
                ...base,
                resumo: `${title.description} tem vencimento em ${brDate(due)}.`,
                mensagem: payable
                    ? `Uma nova conta a pagar foi registrada: ${value} para ${party}, com vencimento em ${brDate(due)}.`
                    : `Uma nova conta a receber foi registrada: ${value} de ${party}, com vencimento em ${brDate(due)}.`,
                preheader: payable
                    ? `Nova conta a pagar: ${value} para ${party}.`
                    : `Nova conta a receber: ${value} de ${party}.`,
            };
        case 'PAYABLE_PAID':
            return {
                tituloDetalhes: 'DETALHES DO TÍTULO',
                detalhes: details('Pago em', eventDate),
                resumo: `${title.description} foi pago em ${brDate(eventDate)}.`,
                mensagem: `Tudo certo: o pagamento de ${value} para ${party} foi registrado em ${brDate(eventDate)}.`,
                preheader: `Pagamento de ${value} para ${party} registrado.`,
            };
        case 'RECEIVABLE_RECEIVED':
            return {
                tituloDetalhes: 'DETALHES DO TÍTULO',
                detalhes: details('Recebido em', eventDate),
                resumo: `${title.description} foi recebido em ${brDate(eventDate)}.`,
                mensagem: `Boa notícia: o recebimento de ${value} de ${party} foi registrado em ${brDate(eventDate)}.`,
                preheader: `Recebimento de ${value} de ${party} registrado.`,
            };
        case 'SETTLEMENT_PENDING':
            return {
                ...base,
                resumo: row.description,
                mensagem: `Um pagamento de ${party} chegou pelo Asaas, mas não conseguimos dar baixa sozinhos em ${title.description}. Dá uma olhada no título para corrigir: leva só um minuto.`,
                preheader: `Um recebimento do Asaas precisa da sua atenção.`,
            };
        default:
            return genericCopy(row);
    }
}

/** Texto do aviso de título, para o cliente, em nome da empresa. */
function clientCopy(row: MessageDelivery, now: Date): Copy {
    const title = row.titleRecord!;
    const value = brl(row.amount ?? title.amount);
    const company = row.company.name;
    const due = title.expirationDate;
    const eventDate = row.expirationSnapshot ?? due;
    const details = (dateLabel: string, date: Date): Detail[] => [
        ['Referente a', title.description],
        ['Valor', value],
        [dateLabel, brDate(date)],
        ['Empresa', company],
    ];
    const base = { tituloDetalhes: 'DETALHES DO PAGAMENTO', detalhes: details('Vencimento', due) };
    switch (row.type) {
        case 'RECEIVABLE_DUE':
            return {
                ...base,
                resumo: `${title.description} vence em ${brDate(due)}.`,
                mensagem: `Passando para lembrar que o pagamento de ${value} para ${company}, referente a ${title.description}, vence ${dueIn(due, now)}. Se você já pagou, é só desconsiderar este aviso.`,
                preheader: `${value} para ${company} vence ${dueIn(due, now)}.`,
            };
        case 'RECEIVABLE_OVERDUE':
            return {
                ...base,
                resumo: `${title.description} venceu em ${brDate(due)}.`,
                mensagem: `O pagamento de ${value} para ${company}, referente a ${title.description}, venceu em ${brDate(due)} e ainda não consta como recebido. Se você já pagou, desconsidere este aviso; se precisar de algo, é só entrar em contato com ${company}.`,
                preheader: `${value} para ${company} está em aberto desde ${brDate(due)}.`,
            };
        case 'RECEIVABLE_CREATED':
            return {
                ...base,
                resumo: `${title.description} tem vencimento em ${brDate(due)}.`,
                mensagem: `${company} registrou uma cobrança de ${value}, referente a ${title.description}, com vencimento em ${brDate(due)}.`,
                preheader: `Nova cobrança de ${company}: ${value}.`,
            };
        case 'RECEIVABLE_RECEIVED':
            return {
                tituloDetalhes: 'DETALHES DO PAGAMENTO',
                detalhes: details('Recebido em', eventDate),
                resumo: `${title.description} foi recebido em ${brDate(eventDate)}.`,
                mensagem: `${company} confirmou o recebimento de ${value}, referente a ${title.description}. Obrigado!`,
                preheader: `Pagamento de ${value} confirmado por ${company}.`,
            };
        default:
            return genericCopy(row);
    }
}

/** Variáveis do template de e-mail das notificações, com o contexto do título quando houver. */
export function notificationEmailVariables(
    row: MessageDelivery,
    recipient: EmailRecipient,
    now: Date = new Date(),
): Record<string, string> {
    const [category, status] = labels[row.type];
    const copy = !row.titleRecord
        ? genericCopy(row)
        : recipient.audience === 'client'
          ? clientCopy(row, now)
          : memberCopy(row, now);
    return {
        titulo_email: row.title,
        preheader: copy.preheader,
        categoria_notificacao: category,
        id_notificacao: row.id,
        titulo_notificacao: row.title,
        resumo_notificacao: copy.resumo,
        status_notificacao: status,
        greeting: greetingFor(now),
        nome: recipient.name,
        mensagem: copy.mensagem,
        titulo_detalhes: copy.tituloDetalhes,
        detalhes: copy.detalhes.map(([label, value]) => `${label}: ${value}`).join(' · '),
        detalhes_html: copy.detalhes
            .map(
                ([label, value]) =>
                    `<span style="color:#5b6650;">${escapeHtml(label)}:</span> ${escapeHtml(value)}`,
            )
            .join('<br>'),
        url_acao: recipient.actionUrl,
        texto_botao: recipient.actionText,
        url_preferencias: recipient.preferencesUrl,
        ano: new Intl.DateTimeFormat('pt-BR', {
            year: 'numeric',
            timeZone: 'America/Sao_Paulo',
        }).format(now),
    };
}
