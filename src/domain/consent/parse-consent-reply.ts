export type ConsentReply = 'ACCEPT' | 'REFUSE' | 'REVOKE' | 'RESUME';

export const CONSENT_BUTTON_IDS = {
    accept: 'consent:accept',
    refuse: 'consent:refuse',
    revoke: 'consent:revoke',
    resume: 'consent:resume',
} as const;

const BY_ID: Record<string, ConsentReply> = {
    [CONSENT_BUTTON_IDS.accept]: 'ACCEPT',
    [CONSENT_BUTTON_IDS.refuse]: 'REFUSE',
    [CONSENT_BUTTON_IDS.revoke]: 'REVOKE',
    [CONSENT_BUTTON_IDS.resume]: 'RESUME',
};

/** Só o id exato de um botão do Kontal altera o consentimento; texto digitado é ignorado. */
export function parseConsentReply(buttonId: string | undefined): ConsentReply | null {
    return (buttonId && BY_ID[buttonId]) || null;
}
