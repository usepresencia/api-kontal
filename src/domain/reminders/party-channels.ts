import { canReceive } from '@/domain/consent/party-consent.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import type { DueParty } from './reminder-schedule.repository.interface.js';

/** Canais pelos quais a contraparte pode receber: contato válido e consentimento. */
export function allowedChannels(party: DueParty): ('EMAIL' | 'WHATSAPP')[] {
    const channels: ('EMAIL' | 'WHATSAPP')[] = [];
    if (party.email.trim() && canReceive('EMAIL', party.emailConsent)) channels.push('EMAIL');
    if (normalizeWhatsAppPhone(party.phone) && canReceive('WHATSAPP', party.whatsappConsent))
        channels.push('WHATSAPP');
    return channels;
}
