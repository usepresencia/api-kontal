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
