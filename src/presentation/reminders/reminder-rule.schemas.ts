import { z } from 'zod';

const timing = z.enum(['BEFORE', 'ON_DUE', 'AFTER']);

export const createReminderRuleSchema = z.strictObject({
    kind: z.enum(['PAYABLE', 'RECEIVABLE']),
    timing,
    days: z.number().int().min(0).max(30),
});

export const updateReminderRuleSchema = z
    .strictObject({
        timing: timing.optional(),
        days: z.number().int().min(0).max(30).optional(),
        isActive: z.boolean().optional(),
    })
    .refine(body => Object.keys(body).length > 0, 'Informe ao menos um campo.');
