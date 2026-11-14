import { describe, expect, it } from 'vitest';
import {
    defaultNotificationPreference,
    USER_PREFERENCE_TYPES,
} from './notification-preference.interface.js';

describe('defaultNotificationPreference', () => {
    it.each([
        'PAYABLE_DUE',
        'PAYABLE_OVERDUE',
        'PAYABLE_CREATED',
        'PAYABLE_PAID',
        'RECEIVABLE_DUE',
        'RECEIVABLE_OVERDUE',
        'RECEIVABLE_CREATED',
        'RECEIVABLE_RECEIVED',
    ] as const)('%s liga app e e-mail e deixa o WhatsApp desligado', type => {
        expect(defaultNotificationPreference(type)).toEqual({
            type,
            inApp: true,
            email: true,
            whatsapp: false,
        });
    });
    it('mantém o padrão dos tipos antigos', () => {
        expect(defaultNotificationPreference('INFO').email).toBe(false);
        expect(defaultNotificationPreference('INVITATION_RECEIVED').email).toBe(true);
    });
});

describe('USER_PREFERENCE_TYPES', () => {
    it('expõe ao usuário só os tipos que o alcançam, sem os avisos da contraparte', () => {
        expect([...USER_PREFERENCE_TYPES]).toEqual([
            'INFO',
            'INVITATION_RECEIVED',
            'INVITATION_ACCEPTED',
            'PAYABLE_DUE',
            'PAYABLE_OVERDUE',
            'PAYABLE_CREATED',
            'PAYABLE_PAID',
        ]);
    });
});
