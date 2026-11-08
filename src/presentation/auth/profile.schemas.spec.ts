import { profileBodySchema } from '@/presentation/auth/profile.schemas.js';

describe('profileBodySchema', () => {
    it('normaliza o nome e permite remover o telefone', () => {
        expect(profileBodySchema.parse({ name: ' Ana ', phone: ' ' })).toEqual({
            name: 'Ana',
            phone: null,
        });
    });

    it('aceita telefone com formatação', () => {
        expect(profileBodySchema.parse({ name: 'Ana', phone: '+55 (11) 99999-9999' }).phone).toBe(
            '+55 (11) 99999-9999',
        );
    });

    it.each(['', ' '.repeat(3), 'a'.repeat(101)])('recusa nome inválido', name => {
        expect(profileBodySchema.safeParse({ name, phone: null }).success).toBe(false);
    });

    it.each(['userId', 'email', 'platformRole', 'firebaseUid'])('recusa alteração de %s', field => {
        expect(
            profileBodySchema.safeParse({ name: 'Ana', phone: null, [field]: 'outro' }).success,
        ).toBe(false);
    });

    it.each(['telefone', '+', '----'])('recusa telefone inválido', phone => {
        expect(profileBodySchema.safeParse({ name: 'Ana', phone }).success).toBe(false);
    });
});
