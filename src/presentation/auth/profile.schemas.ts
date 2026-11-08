import { z } from 'zod';

export const profileBodySchema = z.strictObject({
    name: z.string().trim().min(1, 'Informe seu nome.').max(100, 'Use até 100 caracteres.'),
    phone: z
        .string()
        .trim()
        .max(30)
        .regex(/^\+?[\d\s().-]*$/, 'Informe um telefone válido.')
        .refine(value => value === '' || /\d/.test(value), 'Informe um telefone válido.')
        .transform(value => value || null)
        .nullable(),
});

export type ProfileBody = z.infer<typeof profileBodySchema>;
