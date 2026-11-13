import { z } from 'zod';

/** Telefone do contato como digitado: dígitos com máscara opcional. */
export const whatsappPhoneSchema = z
    .string()
    .trim()
    .regex(/^\+?[\d\s().-]{8,20}$/, 'Telefone inválido.');
