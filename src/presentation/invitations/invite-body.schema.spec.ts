import { inviteBodySchema } from './invitations.controller.js';

const body = { email: 'ana@example.com', role: 'OPERATIONAL', deliveryChannels: ['EMAIL'] };

describe('inviteBodySchema', () => {
    it('convite só por e-mail também exige o WhatsApp do convidado', () => {
        const parsed = inviteBodySchema.safeParse(body);
        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues[0]).toMatchObject({
            path: ['phone'],
            message: 'Informe o WhatsApp do convidado.',
        });
    });

    it('aceita o convite por e-mail com WhatsApp válido e mantém o número', () => {
        expect(inviteBodySchema.parse({ ...body, phone: '(11) 98888-7777' }).phone).toBe(
            '(11) 98888-7777',
        );
    });
});
