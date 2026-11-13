import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { EventKind } from '@/domain/reminders/event-rule.js';
import type {
    EventRule,
    IEventRuleRepository,
} from '@/domain/reminders/event-rule.repository.interface.js';
import { EventRulesService } from './event-rules.service.js';

function memoryRepository() {
    const rows: EventRule[] = [];
    let next = 1;
    const repository: IEventRuleRepository = {
        list: async companyId => rows.filter(r => r.companyId === companyId),
        createMany: async (companyId, seeds) => {
            for (const seed of seeds)
                if (
                    !rows.some(
                        r =>
                            r.companyId === companyId &&
                            r.kind === seed.kind &&
                            r.event === seed.event,
                    )
                )
                    rows.push({ id: `e${next++}`, companyId, templateId: null, ...seed });
        },
        update: async (companyId, id, patch) => {
            const row = rows.find(r => r.id === id && r.companyId === companyId);
            if (!row) return null;
            Object.assign(row, patch);
            return row;
        },
        find: async (companyId, kind, event) =>
            rows.find(r => r.companyId === companyId && r.kind === kind && r.event === event) ??
            null,
    };
    return { repository, rows };
}

const compat = (ids: Record<string, string[]> = {}) => ({
    compatibleIds: vi.fn(async () => []),
    compatibleTemplates: vi.fn(async () => []),
    compatibleIdsFor: vi.fn(async (_company: string, purpose: string) => ids[purpose] ?? []),
    compatibleTemplatesFor: vi.fn(async () => []),
});

const A = 'company-a';

describe('EventRulesService', () => {
    it('semeia as quatro regras padrão em ordem estável', async () => {
        const service = new EventRulesService(memoryRepository().repository, compat());
        const rules = await service.list(A);
        expect(rules.map(r => `${r.kind}:${r.event}:${r.isActive}`)).toEqual([
            'PAYABLE:CREATED:true',
            'PAYABLE:SETTLED:true',
            'RECEIVABLE:CREATED:false',
            'RECEIVABLE:SETTLED:true',
        ]);
        expect(await service.list(A)).toHaveLength(4);
    });

    it('liga e desliga uma regra', async () => {
        const service = new EventRulesService(memoryRepository().repository, compat());
        const [first] = await service.list(A);
        expect((await service.update(A, first.id, { isActive: false })).isActive).toBe(false);
    });

    it('aceita um template compatível com a finalidade do evento', async () => {
        const service = new EventRulesService(
            memoryRepository().repository,
            compat({ title_created: ['t-new'], title_settled: ['t-paid'] }),
        );
        const rules = await service.list(A);
        const created = rules.find(r => r.event === 'CREATED')!;
        const settled = rules.find(r => r.event === 'SETTLED')!;
        expect((await service.update(A, created.id, { templateId: 't-new' })).templateId).toBe(
            't-new',
        );
        await expect(service.update(A, settled.id, { templateId: 't-new' })).rejects.toMatchObject({
            code: ErrorCode.VALIDATION_ERROR,
        });
    });

    it('limpar o template é sempre permitido', async () => {
        const service = new EventRulesService(
            memoryRepository().repository,
            compat({ title_created: ['t-new'] }),
        );
        const created = (await service.list(A)).find(r => r.event === 'CREATED')!;
        await service.update(A, created.id, { templateId: 't-new' });
        expect((await service.update(A, created.id, { templateId: null })).templateId).toBeNull();
    });

    it('não altera regra de outra empresa', async () => {
        const service = new EventRulesService(memoryRepository().repository, compat());
        const [mine] = await service.list(A);
        await service.list('company-b');
        await expect(
            service.update('company-b', mine.id, { isActive: false }),
        ).rejects.toMatchObject({
            code: ErrorCode.NOT_FOUND,
        });
    });

    it('recusa um patch vazio', async () => {
        const service = new EventRulesService(memoryRepository().repository, compat());
        const [first] = await service.list(A);
        await expect(service.update(A, first.id, {})).rejects.toMatchObject({
            code: ErrorCode.VALIDATION_ERROR,
        });
    });

    it('lista os templates compatíveis do evento', async () => {
        const service = new EventRulesService(memoryRepository().repository, compat());
        expect(await service.compatibleTemplates(A, 'SETTLED' as EventKind)).toEqual([]);
    });
});
