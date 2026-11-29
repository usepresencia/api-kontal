import type { TemplateDraft } from '@/domain/whatsapp/whatsapp-template.js';
import type { PrismaService } from './prisma.service.js';
import { WhatsAppTemplatePrismaRepository } from './whatsapp-template.prisma.repository.js';

const draft: TemplateDraft = {
    name: 'kontal_titulo_criado',
    language: 'pt_BR',
    category: 'UTILITY',
    bodyText: 'Olá {{1}}',
    bodyExamples: [],
    buttons: [],
};

it('editar um template local não apaga os vínculos: quem decide é a revalidação do serviço', async () => {
    const tx = {
        whatsAppLocalTemplate: {
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
            findFirstOrThrow: vi.fn().mockResolvedValue({
                id: 't1',
                name: draft.name,
                language: 'pt_BR',
                content: draft,
            }),
        },
        whatsAppTemplateBinding: { deleteMany: vi.fn() },
    };
    const repository = new WhatsAppTemplatePrismaRepository({
        $transaction: (run: (client: unknown) => unknown) => run(tx),
    } as unknown as PrismaService);
    await repository.saveLocal('c1', draft, 't1');
    expect(tx.whatsAppTemplateBinding.deleteMany).not.toHaveBeenCalled();
});

it('o template salvo devolve a opção da imagem de prévia; sem ela, fica ausente', async () => {
    const rows = [
        { id: 't1', name: 'a', language: 'pt_BR', content: { ...draft, linkPreview: false } },
        { id: 't2', name: 'b', language: 'pt_BR', content: draft },
    ];
    const repository = new WhatsAppTemplatePrismaRepository({
        whatsAppLocalTemplate: { findMany: vi.fn().mockResolvedValue(rows) },
    } as unknown as PrismaService);
    const [first, second] = await repository.localTemplates('c1');
    expect(first.linkPreview).toBe(false);
    expect(second.linkPreview).toBeUndefined();
});
