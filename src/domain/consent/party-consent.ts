export type ConsentStatus = 'UNKNOWN' | 'PENDING' | 'ACCEPTED' | 'REFUSED' | 'OPTED_OUT';
export type ConsentSource = 'BUTTON' | 'LINK' | 'OWNER' | 'SYSTEM';
export type ConsentChannel = 'EMAIL' | 'WHATSAPP';

/**
 * Se a contraparte pode receber avisos pelo canal.
 * E-mail é presumido (só o descadastro bloqueia); WhatsApp exige aceite explícito.
 */
export function canReceive(channel: ConsentChannel, status: ConsentStatus | null): boolean {
    if (channel === 'EMAIL') return status !== 'OPTED_OUT';
    return status === 'ACCEPTED';
}

/** Membro recebe avisos por WhatsApp enquanto não recusar. */
export function canReceiveAsMember(status: ConsentStatus | null): boolean {
    return status !== 'REFUSED';
}
