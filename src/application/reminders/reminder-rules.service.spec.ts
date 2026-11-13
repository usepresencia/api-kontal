import { describe, expect, it } from 'vitest';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    IReminderRuleRepository,
    ReminderRule,
} from '@/domain/reminders/reminder-rule.repository.interface.js';
import { ReminderRulesService } from './reminder-rules.service.js';

function memoryRepository(): IReminderRuleRepository & { rows: ReminderRule[] } {
    const rows: ReminderRule[] = [];
    let next = 1;
    return {
        rows,
        list: async companyId => rows.filter(r => r.companyId === companyId),
        createMany: async (companyId, data) => {
            for (const item of data)
                rows.push({
                    id: `r${next++}`,
                    companyId,
                    isActive: true,
                    templateId: null,
                    ...item,
                });
        },
        create: async (companyId, data) => {
            const row: ReminderRule = {
                id: `r${next++}`,
                companyId,
                isActive: true,
                templateId: null,
                ...data,
            };
            rows.push(row);
            return row;
        },
        update: async (companyId, id, data) => {
            const row = rows.find(r => r.id === id && r.companyId === companyId);
            if (!row) return null;
            Object.assign(row, data);
            return row;
        },
        remove: async (companyId, id) => {
            const at = rows.findIndex(r => r.id === id && r.companyId === companyId);
            if (at < 0) return false;
            rows.splice(at, 1);
            return true;
        },
    };
}

const A = 'company-a';
const B = 'company-b';

describe('ReminderRulesService', () => {
    it('semeia o padrão em uma empresa sem regras', async () => {
        const service = new ReminderRulesService(memoryRepository());
        const rules = await service.list(A);
        expect(rules.filter(r => r.kind === 'PAYABLE')).toHaveLength(2);
        expect(rules.filter(r => r.kind === 'RECEIVABLE')).toHaveLength(3);
        expect(await service.list(A)).toHaveLength(5);
    });

    it('recusa a sexta regra do mesmo tipo', async () => {
        const repo = memoryRepository();
        const service = new ReminderRulesService(repo);
        await service.list(A);
        await service.create(A, { kind: 'PAYABLE', timing: 'BEFORE', days: 5 });
        await service.create(A, { kind: 'PAYABLE', timing: 'BEFORE', days: 6 });
        await service.create(A, { kind: 'PAYABLE', timing: 'AFTER', days: 2 });
        await expect(
            service.create(A, { kind: 'PAYABLE', timing: 'AFTER', days: 4 }),
        ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    });

    it('recusa dias inválidos e regra repetida', async () => {
        const service = new ReminderRulesService(memoryRepository());
        await service.list(A);
        await expect(
            service.create(A, { kind: 'PAYABLE', timing: 'BEFORE', days: 0 }),
        ).rejects.toBeInstanceOf(DomainError);
        await expect(
            service.create(A, { kind: 'PAYABLE', timing: 'BEFORE', days: 3 }),
        ).rejects.toMatchObject({ code: ErrorCode.CONFLICT });
    });

    it('não altera nem remove regra de outra empresa', async () => {
        const repo = memoryRepository();
        const service = new ReminderRulesService(repo);
        const [mine] = await service.list(A);
        await service.list(B);
        await expect(service.update(B, mine.id, { isActive: false })).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
        await expect(service.remove(B, mine.id)).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
        expect(repo.rows.find(r => r.id === mine.id)?.isActive).toBe(true);
    });

    it('valida a combinação ao atualizar o momento', async () => {
        const service = new ReminderRulesService(memoryRepository());
        const rules = await service.list(A);
        const onDue = rules.find(r => r.timing === 'ON_DUE' && r.kind === 'PAYABLE')!;
        await expect(
            service.update(A, onDue.id, { timing: 'BEFORE', days: 0 }),
        ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    });
});
