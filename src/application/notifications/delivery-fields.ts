import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import { isEventType } from '@/domain/reminders/event-rule.js';
import type { TemplateFields, VariableField } from '@/domain/whatsapp/whatsapp-template.js';

const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });
const brDate = (date: Date) => {
    const iso = date.toISOString().slice(0, 10);
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};

/** Destinatário e link de pagamento de uma entrega de título. */
export interface DeliveryRecipient {
    name: string;
    phone: string;
    paymentLink: string | null;
}

/** Valores, só dos campos pedidos, para o aviso de título da entrega. */
export function deliveryFieldValues(
    row: MessageDelivery,
    recipient: DeliveryRecipient,
    fields: VariableField[],
): TemplateFields {
    const title = row.titleRecord;
    const value = (field: VariableField): string | undefined => {
        switch (field) {
            case 'RECIPIENT_NAME':
                return recipient.name;
            case 'RECIPIENT_PHONE':
                return recipient.phone;
            case 'COMPANY_NAME':
                return row.company.name;
            case 'TITLE_DESCRIPTION':
                return title?.description;
            case 'TITLE_AMOUNT':
                return title ? `R$ ${money.format(row.amount ?? title.amount)}` : undefined;
            case 'TITLE_DUE_DATE':
                if (!title) return undefined;
                return brDate(
                    isEventType(row.type) && row.expirationSnapshot
                        ? row.expirationSnapshot
                        : title.expirationDate,
                );
            case 'PAYMENT_LINK':
                return recipient.paymentLink ?? undefined;
            default:
                return undefined;
        }
    };
    const values: TemplateFields = {};
    for (const field of fields) {
        const found = value(field);
        if (found !== undefined) values[field] = found;
    }
    return values;
}
