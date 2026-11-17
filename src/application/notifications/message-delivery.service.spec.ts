import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { IEmailTransport } from '@/domain/email/email-transport.interface.js';
import type { IInvitationUnitOfWork } from '@/domain/invitations/invitation-unit-of-work.interface.js';
import type {
    IMessageDeliveryRepository,
    MessageDelivery,
} from '@/domain/notifications/message-delivery.repository.interface.js';
import type { InvitationDeliveryService } from '@/application/invitations/invitation-delivery.service.js';
import type { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { MessageDeliveryService } from './message-delivery.service.js';
const titleFields = (name: string, description: string, amount: string, dueDate: string) => ({
    RECIPIENT_NAME: name,
    TITLE_DESCRIPTION: description,
    TITLE_AMOUNT: amount,
    TITLE_DUE_DATE: dueDate,
});
const repository = { claim: vi.fn(), preference: vi.fn(), finish: vi.fn(), consent: vi.fn() };
const mail = { assertReady: vi.fn(), send: vi.fn() },
    whatsapp = {
        send: vi.fn(),
        sendPurpose: vi.fn(),
        sendTemplateById: vi.fn(),
        // Adaptador temporário para as asserções antigas; a Task 4 reescreve este spec.
        sendTemplate: (...[c, p, use, id, f]: unknown[]): unknown =>
            id ? whatsapp.sendTemplateById(c, p, id, use, f) : whatsapp.sendPurpose(c, p, use, f),
    },
    invitations = { send: vi.fn() };
const tx = { sendCounts: vi.fn(), recordSend: vi.fn() };
const work = { transaction: vi.fn() };
const partyConsent = {
    unsubscribeLinks: vi.fn(() => ({
        page: 'https://app.kontal.test/descadastro?token=abc.def',
        oneClick: 'https://api.kontal.test/api/v1/public/consent/unsubscribe/abc.def',
    })),
};
const service = new MessageDeliveryService(
    repository as IMessageDeliveryRepository,
    mail as IEmailTransport,
    whatsapp as unknown as WhatsAppSenderService,
    invitations as unknown as InvitationDeliveryService,
    work as IInvitationUnitOfWork,
    { get: () => 'https://app.kontal.test' } as unknown as ConfigService<Env, true>,
    partyConsent as never,
);
let row: MessageDelivery;
beforeEach(() => {
    vi.resetAllMocks();
    row = {
        id: 'delivery',
        userId: 'user',
        companyId: 'company',
        type: 'INFO',
        channel: 'WHATSAPP',
        title: 'Lançamento',
        description: 'Descrição',
        attempts: 1,
        invitationId: null,
        invitationSentAt: null,
        company: { isActive: true },
        user: {
            name: 'Maria da Silva',
            email: 'user@example.test',
            phone: '11999999999',
            platformAccess: null,
            memberships: [{ companyId: 'company' }],
        },
        invitation: null,
        titleId: null,
        expirationSnapshot: null,
        titleRecord: null,
        rule: null,
        partyId: null,
        party: null,
        templateId: null,
        amount: null,
        chargeToken: null,
    };
    repository.claim.mockImplementation(async () => row);
    repository.preference.mockResolvedValue({ inApp: true, email: true, whatsapp: true });
    tx.sendCounts.mockResolvedValue({ company: 0, actor: 0 });
    work.transaction.mockImplementation(run => run(tx));
});
function invitation() {
    const sent = new Date();
    row.invitationId = 'invite';
    row.invitationSentAt = sent;
    row.invitation = {
        id: 'invite',
        companyId: 'company',
        email: 'user@example.test',
        name: 'Pessoa',
        role: 'OPERATIONAL',
        status: 'PENDING',
        deliveryStatus: 'PENDING',
        expiresAt: new Date(Date.now() + 86400000),
        lastSentAt: sent,
        invitedById: 'owner',
        acceptedAt: null,
        company: { name: 'Empresa' },
        invitedBy: { platformAccess: null, memberships: [{ companyId: 'company' }] },
    };
}
it('não reprocessa uma entrega já consumida', async () => {
    repository.claim.mockResolvedValue(null);
    await service.deliver(row.id);
    expect(whatsapp.send).not.toHaveBeenCalled();
    expect(repository.finish).not.toHaveBeenCalled();
});
it('entrega somente depois de consultar a preferência atual', async () => {
    await service.deliver(row.id);
    expect(repository.preference).toHaveBeenCalledWith('user', 'INFO');
    expect(whatsapp.send).toHaveBeenCalledWith(
        'company',
        '11999999999',
        'notification',
        expect.stringContaining('https://app.kontal.test/meu-perfil?secao=notificacoes'),
        expect.objectContaining({
            REQUEST_TITLE: expect.any(String),
            ACTION_LINK: 'https://app.kontal.test/meu-perfil?secao=notificacoes',
        }),
    );
    expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
});
it.each(['opt-out', 'membership-removed', 'company-inactive'])(
    'cancela sem enviar: %s',
    async reason => {
        if (reason === 'opt-out') repository.preference.mockResolvedValue({ whatsapp: false });
        if (reason === 'membership-removed') row.user!.memberships = [];
        if (reason === 'company-inactive') row.company.isActive = false;
        await service.deliver(row.id);
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
        expect(whatsapp.send).not.toHaveBeenCalled();
    },
);
it('reutiliza o transporte de e-mail para eventos automáticos', async () => {
    row.channel = 'EMAIL';
    await service.deliver(row.id);
    expect(mail.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'user@example.test', category: 'notification' }),
    );
    expect(whatsapp.send).not.toHaveBeenCalled();
});
it.each([1, 3])(
    'registra falha segura na tentativa %s sem vazar dados no Redis',
    async attempts => {
        row.attempts = attempts;
        whatsapp.send.mockRejectedValue(new Error('token-secreto-provider'));
        await expect(service.deliver(row.id)).rejects.toThrow(
            'Falha temporária no envio da mensagem.',
        );
        expect(repository.finish).toHaveBeenCalledWith(row, attempts === 3 ? 'FAILED' : 'RETRYING');
    },
);
it.each(['revoked', 'expired', 'superseded', 'owner-removed'])(
    'descarta convite inválido antes do envio: %s',
    async reason => {
        invitation();
        const invite = row.invitation!;
        if (reason === 'revoked') invite.status = 'REVOKED';
        if (reason === 'expired') invite.expiresAt = new Date(0);
        if (reason === 'superseded') invite.lastSentAt = new Date(0);
        if (reason === 'owner-removed') invite.invitedBy.memberships = [];
        await service.deliver(row.id);
        expect(invitations.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    },
);
it('cada repetição do convite reserva uma tentativa dentro do mesmo limite de envio', async () => {
    invitation();
    row.attempts = 2;
    await service.deliver(row.id);
    expect(tx.recordSend).toHaveBeenCalledWith('invite', 'company', 'owner', expect.any(Date), {
        queueDelivery: false,
    });
    expect(invitations.send).toHaveBeenCalledOnce();
});
it('limite atingido impede a repetição sem reenfileirar um novo convite', async () => {
    invitation();
    row.attempts = 2;
    tx.sendCounts.mockResolvedValue({ company: 20, actor: 0 });
    await expect(service.deliver(row.id)).rejects.toThrow();
    expect(invitations.send).not.toHaveBeenCalled();
    expect(tx.recordSend).not.toHaveBeenCalled();
});

function reminder(overrides: Partial<MessageDelivery> = {}) {
    const due = new Date('2026-11-15T00:00:00.000Z');
    Object.assign(row, {
        type: 'PAYABLE_DUE',
        title: 'Conta a pagar vence em 3 dias',
        titleId: 'title-1',
        expirationSnapshot: due,
        titleRecord: { status: 'OPEN', expirationDate: due },
        rule: { isActive: true, templateId: null },
        ...overrides,
    });
}
describe('lembretes de vencimento', () => {
    it('envia por WhatsApp quando título, regra e preferência continuam válidos', async () => {
        reminder();
        await service.deliver(row.id);
        expect(whatsapp.send).toHaveBeenCalledTimes(1);
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });
    it.each([
        [
            'título pago',
            {
                titleRecord: {
                    status: 'SETTLED',
                    expirationDate: new Date('2026-11-15T00:00:00.000Z'),
                },
            },
        ],
        [
            'título baixado',
            {
                titleRecord: {
                    status: 'WRITTEN_OFF',
                    expirationDate: new Date('2026-11-15T00:00:00.000Z'),
                },
            },
        ],
        [
            'vencimento alterado',
            {
                titleRecord: {
                    status: 'OPEN',
                    expirationDate: new Date('2026-11-20T00:00:00.000Z'),
                },
            },
        ],
        ['título removido', { titleRecord: null }],
        ['regra desligada', { rule: { isActive: false } }],
        ['regra removida', { rule: null }],
    ] as const)('cancela sem enviar: %s', async (_name, overrides) => {
        reminder(overrides as Partial<MessageDelivery>);
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(mail.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });
    it('usa o template da regra com o primeiro nome do dono, a descrição, o valor e a data', async () => {
        reminder({
            rule: { isActive: true, templateId: 'template-1' },
            amount: 1500,
            titleRecord: {
                status: 'OPEN',
                description: 'Aluguel',
                amount: 1500,
                expirationDate: new Date('2026-11-15T00:00:00.000Z'),
            },
        } as Partial<MessageDelivery>);
        await service.deliver(row.id);
        expect(whatsapp.sendTemplateById).toHaveBeenCalledWith(
            'company',
            '11999999999',
            'template-1',
            'reminder_due',
            titleFields('Maria', 'Aluguel', 'R$ 1.500,00', '15/11/2026'),
        );
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });
    it('cancela quando o usuário desligou o canal', async () => {
        reminder();
        repository.preference.mockResolvedValue({ whatsapp: false });
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });
});

function toParty(overrides: Partial<MessageDelivery> = {}) {
    const due = new Date('2026-11-15T00:00:00.000Z');
    Object.assign(row, {
        userId: null,
        user: null,
        type: 'RECEIVABLE_DUE',
        title: 'Conta a receber vence em 3 dias',
        description: 'Mensalidade · R$ 1.250,00',
        partyId: 'party-1',
        party: {
            name: 'Acme Comércio',
            email: 'financeiro@acme.example',
            phone: '(11) 98888-7777',
        },
        titleId: 'title-1',
        expirationSnapshot: due,
        titleRecord: {
            status: 'OPEN',
            expirationDate: due,
            description: 'Mensalidade de novembro',
            amount: 1250,
        },
        rule: { isActive: true, templateId: null },
        ...overrides,
    });
    repository.consent.mockResolvedValue(null);
}
describe('lembretes para a contraparte', () => {
    it('e-mail leva o link de descadastro no texto e nos cabeçalhos', async () => {
        toParty({ channel: 'EMAIL' });
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'financeiro@acme.example',
                subject: 'Conta a receber vence em 3 dias',
                text: expect.stringContaining('https://app.kontal.test/descadastro?token=abc.def'),
                headers: {
                    'List-Unsubscribe':
                        '<https://api.kontal.test/api/v1/public/consent/unsubscribe/abc.def>',
                    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                },
            }),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('WhatsApp usa a finalidade de vencimento com nome, descrição, valor e data', async () => {
        toParty({ channel: 'WHATSAPP' });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            titleFields('Acme Comércio', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('atraso usa a finalidade de atraso', async () => {
        toParty({ channel: 'WHATSAPP', type: 'RECEIVABLE_OVERDUE' });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            expect.any(String),
            'reminder_overdue',
            expect.any(Object),
        );
    });

    it.each([
        ['e-mail descadastrado depois da criação', 'EMAIL', 'OPTED_OUT'],
        ['WhatsApp revogado depois da criação', 'WHATSAPP', 'REFUSED'],
        ['WhatsApp que nunca foi aceito', 'WHATSAPP', 'PENDING'],
    ] as const)('cancela sem enviar: %s', async (_name, channel, status) => {
        toParty({ channel });
        repository.consent.mockResolvedValue(status);
        await service.deliver(row.id);
        expect(mail.send).not.toHaveBeenCalled();
        expect(whatsapp.sendPurpose).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });

    it('cancela quando o título foi pago', async () => {
        toParty({
            channel: 'EMAIL',
            titleRecord: {
                status: 'SETTLED',
                expirationDate: new Date('2026-11-15T00:00:00.000Z'),
                description: 'x',
                amount: 1,
            },
        });
        await service.deliver(row.id);
        expect(mail.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });
});

describe('lembrete com o template escolhido na regra', () => {
    it('envia pelo template da regra, com os mesmos quatro valores', async () => {
        toParty({ channel: 'WHATSAPP', rule: { isActive: true, templateId: 'tpl-9' } });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendTemplateById).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'tpl-9',
            'reminder_due',
            titleFields('Acme Comércio', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'),
        );
        expect(whatsapp.sendPurpose).not.toHaveBeenCalled();
    });
});

describe('link de pagamento nos avisos à contraparte', () => {
    const link = 'https://app.kontal.test/pagar/token-publico';
    const parameters = titleFields(
        'Acme Comércio',
        'Mensalidade de novembro',
        'R$ 1.250,00',
        '15/11/2026',
    );
    const whatsappParty = (overrides: Partial<MessageDelivery>) => {
        toParty(overrides);
        repository.consent.mockResolvedValue('ACCEPTED');
    };

    it('WhatsApp com cobrança ativa usa o template de cobrança, com o link', async () => {
        whatsappParty({ chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith('company', '(11) 98888-7777', 'charge', {
            ...parameters,
            PAYMENT_LINK: link,
        });
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('vale também para o atraso e para o título criado', async () => {
        for (const type of ['RECEIVABLE_OVERDUE', 'RECEIVABLE_CREATED'] as const) {
            whatsapp.sendPurpose.mockClear();
            whatsappParty({ type, chargeToken: 'token-publico' });
            await service.deliver(row.id);
            expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
                'company',
                '(11) 98888-7777',
                'charge',
                expect.objectContaining({ PAYMENT_LINK: link }),
            );
        }
    });

    it('o template escolhido pelo dono continua valendo, sem o link', async () => {
        whatsappParty({
            chargeToken: 'token-publico',
            rule: { isActive: true, templateId: 'tpl-1' },
        });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplateById).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'tpl-1',
            'reminder_due',
            parameters,
        );
        expect(whatsapp.sendPurpose).not.toHaveBeenCalled();
    });

    it('recebimento confirmado nunca leva o link', async () => {
        whatsappParty({ type: 'RECEIVABLE_RECEIVED', chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'title_settled',
            parameters,
        );
    });

    it('sem o template de cobrança na conexão, cai no aviso comum e a entrega não falha', async () => {
        whatsappParty({ chargeToken: 'token-publico' });
        whatsapp.sendPurpose.mockRejectedValueOnce(
            new DomainError(ErrorCode.WHATSAPP_NOT_CONFIGURED, 'sem template'),
        );
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenLastCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            parameters,
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('e-mail traz o link de pagamento no texto e como ação, mantendo o descadastro', async () => {
        toParty({ channel: 'EMAIL', chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                text: expect.stringContaining(link),
                variables: expect.objectContaining({ action_url: link }),
                headers: expect.objectContaining({
                    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                }),
            }),
        );
        expect(mail.send.mock.calls[0][0].text).toContain(
            'https://app.kontal.test/descadastro?token=abc.def',
        );
    });

    it('sem cobrança, nada muda', async () => {
        whatsappParty({ chargeToken: null });
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            parameters,
        );
    });
});

describe('pendência de baixa do Asaas', () => {
    it('o aviso ao dono leva ao título, onde está a correção', async () => {
        const due = new Date('2026-11-15T00:00:00.000Z');
        Object.assign(row, {
            type: 'SETTLEMENT_PENDING',
            channel: 'EMAIL',
            title: 'Recebimento do Asaas aguardando correção',
            titleId: 'title-9',
            expirationSnapshot: due,
            titleRecord: { status: 'SETTLED', expirationDate: due },
            rule: null,
        });
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                text: expect.stringContaining('https://app.kontal.test/operacoes/titulos/title-9'),
            }),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });
});

describe('avisos de movimentação', () => {
    const paid = new Date('2026-11-13T00:00:00.000Z');
    const settledTitle = {
        status: 'SETTLED',
        expirationDate: new Date('2026-11-20T00:00:00.000Z'),
        description: 'Mensalidade de novembro',
        amount: 1250,
    };

    it('o aviso de recebimento sai mesmo com o título já baixado, com o valor e a data do pagamento', async () => {
        toParty({
            channel: 'WHATSAPP',
            type: 'RECEIVABLE_RECEIVED',
            titleRecord: settledTitle,
            rule: null,
            expirationSnapshot: paid,
            amount: 600,
        });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'title_settled',
            titleFields('Acme Comércio', 'Mensalidade de novembro', 'R$ 600,00', '13/11/2026'),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('o aviso de criação usa a finalidade de criação', async () => {
        toParty({
            channel: 'WHATSAPP',
            type: 'RECEIVABLE_CREATED',
            rule: null,
            expirationSnapshot: new Date('2026-11-20T00:00:00.000Z'),
            amount: 1250,
        });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendPurpose).toHaveBeenCalledWith(
            'company',
            expect.any(String),
            'title_created',
            expect.objectContaining({ TITLE_AMOUNT: 'R$ 1.250,00', TITLE_DUE_DATE: '20/11/2026' }),
        );
    });

    it('usa o template escolhido na regra de evento', async () => {
        toParty({
            channel: 'WHATSAPP',
            type: 'RECEIVABLE_RECEIVED',
            rule: null,
            templateId: 'tpl-3',
            expirationSnapshot: paid,
            amount: 600,
        });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendTemplateById).toHaveBeenCalledWith(
            'company',
            expect.any(String),
            'tpl-3',
            expect.any(String),
            expect.any(Object),
        );
        expect(whatsapp.sendPurpose).not.toHaveBeenCalled();
    });

    it('e-mail do aviso de recebimento mantém o link de descadastro', async () => {
        toParty({
            channel: 'EMAIL',
            type: 'RECEIVABLE_RECEIVED',
            titleRecord: settledTitle,
            rule: null,
            expirationSnapshot: paid,
        });
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                headers: expect.objectContaining({ 'List-Unsubscribe-Post': expect.any(String) }),
            }),
        );
    });

    it('cliente que se descadastrou depois não recebe o aviso', async () => {
        toParty({
            channel: 'EMAIL',
            type: 'RECEIVABLE_RECEIVED',
            rule: null,
            expirationSnapshot: paid,
        });
        repository.consent.mockResolvedValue('OPTED_OUT');
        await service.deliver(row.id);
        expect(mail.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });

    it('o pagamento realizado chega ao dono mesmo com o título baixado', async () => {
        row.userId = 'user';
        Object.assign(row, {
            type: 'PAYABLE_PAID',
            titleId: 'title-1',
            titleRecord: settledTitle,
            expirationSnapshot: paid,
            rule: null,
        });
        await service.deliver(row.id);
        expect(whatsapp.send).toHaveBeenCalledTimes(1);
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('o aviso de um título removido não sai', async () => {
        row.userId = 'user';
        Object.assign(row, {
            type: 'PAYABLE_CREATED',
            titleId: 'title-1',
            titleRecord: null,
            expirationSnapshot: paid,
            rule: null,
        });
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });
});
