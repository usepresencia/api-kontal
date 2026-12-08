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
import {
    TemplateFillError,
    type TemplateFields,
    type VariableField,
} from '@/domain/whatsapp/whatsapp-template.js';
import { ConsentMessageSender } from './consent-message.sender.js';
import { InvitationMessageSender } from './invitation-message.sender.js';
import { MemberMessageSender } from './member-message.sender.js';
import { MessageDeliveryService } from './message-delivery.service.js';
import { PartyMessageSender } from './party-message.sender.js';
const titleFields = (name: string, description: string, amount: string, dueDate: string) => ({
    RECIPIENT_NAME: name,
    TITLE_DESCRIPTION: description,
    TITLE_AMOUNT: amount,
    TITLE_DUE_DATE: dueDate,
});
const TITLE: VariableField[] = [
    'RECIPIENT_NAME',
    'TITLE_DESCRIPTION',
    'TITLE_AMOUNT',
    'TITLE_DUE_DATE',
];
/** Valores que o envio montou para os campos que o template pede. */
const sentValues = (fields: VariableField[] = TITLE, call = 0) =>
    (whatsapp.sendTemplate.mock.calls[call][4] as (f: VariableField[]) => TemplateFields)(fields);
const repository = { claim: vi.fn(), preference: vi.fn(), finish: vi.fn(), consent: vi.fn() };
const mail = { assertReady: vi.fn(), send: vi.fn() },
    whatsapp = { send: vi.fn(), sendTemplate: vi.fn() },
    invitations = { send: vi.fn() };
const tx = { sendCounts: vi.fn(), recordSend: vi.fn() };
const work = { transaction: vi.fn() };
const partyConsent = {
    unsubscribeLinks: vi.fn(() => ({
        page: 'https://app.kontal.test/descadastro?token=abc.def',
        oneClick: 'https://api.kontal.test/api/v1/public/consent/unsubscribe/abc.def',
    })),
};
const consentRequests = { deliver: vi.fn() };
const memberConsents = { deliver: vi.fn(), canReceive: vi.fn() };
const config = { get: () => 'https://app.kontal.test' } as unknown as ConfigService<Env, true>;
const service = new MessageDeliveryService(
    repository as IMessageDeliveryRepository,
    new InvitationMessageSender(
        work as IInvitationUnitOfWork,
        invitations as unknown as InvitationDeliveryService,
    ),
    new ConsentMessageSender(consentRequests as never, memberConsents as never),
    new PartyMessageSender(
        repository as IMessageDeliveryRepository,
        mail as IEmailTransport,
        whatsapp as unknown as WhatsAppSenderService,
        config,
        partyConsent as never,
    ),
    new MemberMessageSender(
        repository as IMessageDeliveryRepository,
        mail as IEmailTransport,
        whatsapp as unknown as WhatsAppSenderService,
        config,
        memberConsents as never,
    ),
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
        company: { isActive: true, name: 'Presencia' },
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
    memberConsents.canReceive.mockResolvedValue(true);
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
it('não envia e-mail quando o usuário desabilitou esse aviso', async () => {
    row.channel = 'EMAIL';
    repository.preference.mockResolvedValue({ inApp: true, email: false, whatsapp: true });
    await service.deliver(row.id);
    expect(mail.send).not.toHaveBeenCalled();
    expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
});
it('envia as 17 variáveis do template com os dados da notificação e do destinatário', async () => {
    row.channel = 'EMAIL';
    await service.deliver(row.id);
    expect(mail.send.mock.calls[0][0].variables).toEqual({
        titulo_email: 'Lançamento',
        preheader: 'Descrição',
        categoria_notificacao: 'ATUALIZAÇÃO',
        id_notificacao: 'delivery',
        titulo_notificacao: 'Lançamento',
        resumo_notificacao: 'Descrição',
        status_notificacao: 'DISPONÍVEL',
        greeting: expect.stringMatching(/^(Bom dia|Boa tarde|Boa noite)$/),
        nome: 'Maria',
        mensagem: 'Descrição',
        titulo_detalhes: 'DETALHES',
        detalhes: 'Empresa: Presencia',
        detalhes_html: '<span style="color:#5b6650;">Empresa:</span> Presencia',
        url_acao: 'https://app.kontal.test/home',
        texto_botao: 'Acessar o Kontal',
        url_preferencias:
            'https://app.kontal.test/meu-perfil?secao=notificacoes&painel=preferencias',
        ano: new Intl.DateTimeFormat('pt-BR', {
            year: 'numeric',
            timeZone: 'America/Sao_Paulo',
        }).format(new Date()),
    });
    expect(mail.send.mock.calls[0][0].text).toContain(
        `Acessar o Kontal: https://app.kontal.test/home`,
    );
});
it.each([1, 3])(
    'registra falha segura na tentativa %s sem vazar dados no Redis',
    async attempts => {
        row.attempts = attempts;
        whatsapp.send.mockRejectedValue(new Error('token-secreto-provider'));
        await expect(service.deliver(row.id)).rejects.toThrow(
            'Falha temporária no envio da mensagem.',
        );
        if (attempts === 3)
            expect(repository.finish).toHaveBeenCalledWith(
                row,
                'FAILED',
                'Não foi possível enviar depois de três tentativas.',
            );
        else expect(repository.finish).toHaveBeenCalledWith(row, 'RETRYING');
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
    it('envia pelo template vinculado ao uso quando a regra não escolheu um', async () => {
        reminder();
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '11999999999',
            'member_reminder_due',
            null,
            expect.any(Function),
        );
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });
    it.each([
        ['PAYABLE_DUE', 'member_reminder_due'],
        ['RECEIVABLE_DUE', 'member_reminder_due'],
        ['PAYABLE_OVERDUE', 'member_reminder_overdue'],
        ['RECEIVABLE_OVERDUE', 'member_reminder_overdue'],
    ] as const)('o aviso %s usa o template do uso %s', async (type, use) => {
        reminder({ type });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '11999999999',
            use,
            null,
            expect.any(Function),
        );
        expect(whatsapp.send).not.toHaveBeenCalled();
    });
    it('registra a falha, em vez de mandar texto, quando o uso não tem template', async () => {
        reminder();
        whatsapp.sendTemplate.mockRejectedValue(
            new TemplateFillError('Nenhum template escolhido para "lembrete de vencimento".'),
        );
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(
            row,
            'FAILED',
            expect.stringContaining('Nenhum template'),
        );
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
    it('ignora o template da regra, que é do cliente, e manda o primeiro nome do dono com os dados do título', async () => {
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
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '11999999999',
            'member_reminder_due',
            null,
            expect.any(Function),
        );
        expect(sentValues()).toEqual(titleFields('Maria', 'Aluguel', 'R$ 1.500,00', '15/11/2026'));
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
            partyName: null,
            partySocialReason: null,
        },
        rule: { isActive: true, templateId: null },
        chargeToken: 'token-publico',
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
                variables: expect.objectContaining({
                    nome: 'Acme Comércio',
                    categoria_notificacao: 'CONTA A RECEBER',
                    status_notificacao: 'A VENCER',
                    url_acao: 'https://app.kontal.test/pagar/token-publico',
                    texto_botao: 'Ver pagamento',
                    url_preferencias: 'https://app.kontal.test/descadastro?token=abc.def',
                }),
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
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            null,
            expect.any(Function),
        );
        expect(sentValues()).toEqual(
            titleFields('Acme Comércio', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('atraso usa a finalidade de atraso', async () => {
        toParty({ channel: 'WHATSAPP', type: 'RECEIVABLE_OVERDUE' });
        repository.consent.mockResolvedValue('ACCEPTED');
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            expect.any(String),
            'reminder_overdue',
            null,
            expect.any(Function),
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
        expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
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
                partyName: null,
                partySocialReason: null,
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
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            'tpl-9',
            expect.any(Function),
        );
        expect(sentValues()).toEqual(
            titleFields('Acme Comércio', 'Mensalidade de novembro', 'R$ 1.250,00', '15/11/2026'),
        );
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

    it('com cobrança, o lembrete usa o próprio template e entrega o link a quem o pede', async () => {
        whatsappParty({ chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '(11) 98888-7777',
            'reminder_due',
            null,
            expect.any(Function),
        );
        expect(sentValues([...TITLE, 'PAYMENT_LINK'])).toEqual({
            ...parameters,
            PAYMENT_LINK: link,
        });
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('vale também para o atraso e para o título criado, cada um com o seu uso', async () => {
        for (const [type, use] of [
            ['RECEIVABLE_OVERDUE', 'reminder_overdue'],
            ['RECEIVABLE_CREATED', 'title_created'],
        ] as const) {
            whatsapp.sendTemplate.mockClear();
            whatsappParty({ type, chargeToken: 'token-publico' });
            await service.deliver(row.id);
            expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe(use);
            expect(sentValues(['PAYMENT_LINK'])).toEqual({ PAYMENT_LINK: link });
        }
    });

    it('o template escolhido pelo dono recebe o link quando o pede', async () => {
        whatsappParty({
            chargeToken: 'token-publico',
            rule: { isActive: true, templateId: 'tpl-1' },
        });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate.mock.calls[0][3]).toBe('tpl-1');
        expect(sentValues(['PAYMENT_LINK'])).toEqual({ PAYMENT_LINK: link });
    });

    it('recebimento confirmado nunca leva o link', async () => {
        whatsappParty({ type: 'RECEIVABLE_RECEIVED', chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe('title_settled');
        expect(sentValues(['PAYMENT_LINK'])).toEqual({});
    });

    it('só os campos pedidos pelo template são montados', async () => {
        whatsappParty({ chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(sentValues(['RECIPIENT_NAME', 'COMPANY_NAME', 'RECIPIENT_PHONE'])).toEqual({
            RECIPIENT_NAME: 'Acme Comércio',
            COMPANY_NAME: 'Presencia',
            RECIPIENT_PHONE: '(11) 98888-7777',
        });
    });

    it('e-mail traz o link de pagamento no texto e como ação, mantendo o descadastro', async () => {
        toParty({ channel: 'EMAIL', chargeToken: 'token-publico' });
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                text: expect.stringContaining(link),
                variables: expect.objectContaining({
                    url_acao: link,
                    texto_botao: 'Ver pagamento',
                    url_preferencias: 'https://app.kontal.test/descadastro?token=abc.def',
                }),
                headers: expect.objectContaining({
                    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                }),
            }),
        );
        expect(mail.send.mock.calls[0][0].text).toContain(
            'https://app.kontal.test/descadastro?token=abc.def',
        );
    });

    it.each(['RECEIVABLE_DUE', 'RECEIVABLE_OVERDUE'] as const)(
        'lembrete %s sem cobrança em aberto é cancelado com o motivo',
        async type => {
            whatsappParty({ type, chargeToken: null });
            await service.deliver(row.id);
            expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
            expect(repository.finish).toHaveBeenCalledWith(
                row,
                'CANCELLED',
                'O título não tem mais cobrança em aberto.',
            );
        },
    );

    it('o aviso de título criado sem cobrança segue, com o link sem valor', async () => {
        whatsappParty({ type: 'RECEIVABLE_CREATED', chargeToken: null });
        await service.deliver(row.id);
        expect(sentValues([...TITLE, 'PAYMENT_LINK'])).toEqual(parameters);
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
                variables: expect.objectContaining({
                    url_acao: 'https://app.kontal.test/operacoes/titulos/title-9',
                    url_preferencias:
                        'https://app.kontal.test/meu-perfil?secao=notificacoes&painel=preferencias',
                    status_notificacao: 'BAIXA PENDENTE',
                }),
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
        partyName: null,
        partySocialReason: null,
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
        expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe('title_settled');
        expect(sentValues()).toEqual(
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
        expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe('title_created');
        expect(sentValues()).toMatchObject({
            TITLE_AMOUNT: 'R$ 1.250,00',
            TITLE_DUE_DATE: '20/11/2026',
        });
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
        expect(whatsapp.sendTemplate.mock.calls[0][3]).toBe('tpl-3');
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
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '11999999999',
            'member_title_settled',
            null,
            expect.any(Function),
        );
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('o aviso de baixa pendente, que não tem template de uso, segue como texto', async () => {
        row.userId = 'user';
        Object.assign(row, {
            type: 'SETTLEMENT_PENDING',
            titleId: 'title-1',
            titleRecord: settledTitle,
            expirationSnapshot: paid,
            rule: null,
        });
        await service.deliver(row.id);
        expect(whatsapp.send).toHaveBeenCalledTimes(1);
        expect(whatsapp.sendTemplate).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('o aviso de título criado ao membro usa o template de membro, com a outra parte e o link do título', async () => {
        row.userId = 'user';
        Object.assign(row, {
            type: 'PAYABLE_CREATED',
            titleId: 'title-1',
            titleRecord: {
                ...settledTitle,
                partyName: 'Imob',
                partySocialReason: 'Imobiliária Ltda',
            },
            expirationSnapshot: paid,
            rule: null,
        });
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe('member_title_created');
        expect(
            sentValues(['COUNTERPARTY_ROLE', 'COUNTERPARTY_NAME', 'PAYMENT_LINK', 'ACTION_LINK']),
        ).toEqual({
            COUNTERPARTY_ROLE: 'Fornecedor',
            COUNTERPARTY_NAME: 'Imobiliária Ltda',
            ACTION_LINK: 'https://app.kontal.test/operacoes/titulos/title-1',
        });
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('na conta a receber, a outra parte do título é o cliente', async () => {
        row.userId = 'user';
        Object.assign(row, {
            type: 'RECEIVABLE_RECEIVED',
            titleId: 'title-1',
            titleRecord: { ...settledTitle, partyName: 'Acme', partySocialReason: null },
            expirationSnapshot: paid,
            rule: null,
        });
        await service.deliver(row.id);
        expect(sentValues(['COUNTERPARTY_ROLE', 'COUNTERPARTY_NAME'])).toEqual({
            COUNTERPARTY_ROLE: 'Cliente',
            COUNTERPARTY_NAME: 'Acme',
        });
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

describe('falhas com motivo', () => {
    beforeEach(() => {
        toParty({ channel: 'WHATSAPP' });
        repository.consent.mockResolvedValue('ACCEPTED');
    });

    it('sem cobrança, template com link de pagamento falha na hora com o motivo e sem nova tentativa', async () => {
        whatsapp.sendTemplate.mockRejectedValue(
            new TemplateFillError(
                'O template lembrete usa o link de pagamento no botão, mas este título não tem cobrança.',
            ),
        );
        await expect(service.deliver(row.id)).resolves.toBeUndefined();
        expect(repository.finish).toHaveBeenCalledWith(
            row,
            'FAILED',
            'O template lembrete usa o link de pagamento no botão, mas este título não tem cobrança.',
        );
    });

    it('erro do provedor continua em RETRYING sem motivo até a terceira tentativa', async () => {
        whatsapp.sendTemplate.mockRejectedValue(new Error('timeout'));
        await expect(service.deliver(row.id)).rejects.toThrow();
        expect(repository.finish).toHaveBeenCalledWith(row, 'RETRYING');
        row.attempts = 3;
        await expect(service.deliver(row.id)).rejects.toThrow();
        expect(repository.finish).toHaveBeenLastCalledWith(
            row,
            'FAILED',
            'Não foi possível enviar depois de três tentativas.',
        );
    });
});

describe('avisos a membros por WhatsApp', () => {
    it('conta a pagar vencida usa o uso de atraso', async () => {
        reminder({
            type: 'PAYABLE_OVERDUE',
            rule: { isActive: true, templateId: 'template-1' },
        } as Partial<MessageDelivery>);
        await service.deliver(row.id);
        expect(whatsapp.sendTemplate.mock.calls[0][2]).toBe('member_reminder_overdue');
    });
});

describe('pedido de consentimento pela fila', () => {
    beforeEach(() => {
        Object.assign(row, {
            userId: null,
            user: null,
            type: 'CONSENT_REQUEST',
            partyId: 'party-1',
            party: { name: 'Acme', email: '', phone: '(11) 98888-7777' },
        });
    });

    it('entrega o pedido pelo serviço de consentimento, sem exigir consentimento antes', async () => {
        consentRequests.deliver.mockResolvedValue('SENT');
        await service.deliver(row.id);
        expect(consentRequests.deliver).toHaveBeenCalledWith('company', 'party-1');
        expect(repository.consent).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('pedido que não tem mais como sair é cancelado', async () => {
        consentRequests.deliver.mockResolvedValue('SKIPPED');
        await service.deliver(row.id);
        expect(repository.finish).toHaveBeenCalledWith(row, 'CANCELLED');
    });

    it('template sem os botões falha na hora com o motivo', async () => {
        consentRequests.deliver.mockRejectedValue(new TemplateFillError('Sem os botões.'));
        await service.deliver(row.id);
        expect(repository.finish).toHaveBeenCalledWith(row, 'FAILED', 'Sem os botões.');
    });
});

describe('consentimento do membro', () => {
    it('o pedido do membro é entregue pelo serviço de consentimento do membro', async () => {
        row.type = 'CONSENT_REQUEST';
        memberConsents.deliver.mockResolvedValue('SENT');
        await service.deliver(row.id);
        expect(memberConsents.deliver).toHaveBeenCalledWith('company', 'user');
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('aviso interno por WhatsApp sai com consentimento desconhecido', async () => {
        await service.deliver(row.id);
        expect(memberConsents.canReceive).toHaveBeenCalledWith('company', 'user');
        expect(whatsapp.send).toHaveBeenCalled();
    });

    it('membro que recusou não recebe, e o motivo fica registrado', async () => {
        memberConsents.canReceive.mockResolvedValue(false);
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(repository.finish).toHaveBeenCalledWith(
            row,
            'CANCELLED',
            'O membro recusou avisos por WhatsApp.',
        );
    });

    it('e-mail não depende do consentimento de WhatsApp', async () => {
        row.channel = 'EMAIL';
        memberConsents.canReceive.mockResolvedValue(false);
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalled();
    });
});

describe('movimentação pendente do banco', () => {
    beforeEach(() => {
        Object.assign(row, {
            type: 'MOVEMENT_PENDING',
            title: 'Movimentação do banco aguardando decisão',
            description: 'Pagador não identificado · R$ 150,00',
            titleId: null,
            expirationSnapshot: null,
            titleRecord: null,
        });
    });

    it('o e-mail ao dono leva à tela de movimentações, mesmo sem título', async () => {
        row.channel = 'EMAIL';
        await service.deliver(row.id);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                variables: expect.objectContaining({
                    url_acao: 'https://app.kontal.test/operacoes/movimentacoes',
                    status_notificacao: 'PENDENTE',
                }),
            }),
        );
        expect(repository.finish).toHaveBeenCalledWith(row, 'SENT');
    });

    it('o WhatsApp vai pelo template do aviso, com o detalhe e o link da tela de movimentações', async () => {
        await service.deliver(row.id);
        expect(whatsapp.send).not.toHaveBeenCalled();
        expect(whatsapp.sendTemplate).toHaveBeenCalledWith(
            'company',
            '11999999999',
            'member_movement_pending',
            null,
            expect.any(Function),
        );
        expect(
            sentValues(['RECIPIENT_NAME', 'COMPANY_NAME', 'REQUEST_DETAIL', 'ACTION_LINK']),
        ).toEqual({
            RECIPIENT_NAME: 'Maria',
            COMPANY_NAME: 'Presencia',
            REQUEST_DETAIL: 'Pagador não identificado · R$ 150,00',
            ACTION_LINK: 'https://app.kontal.test/operacoes/movimentacoes',
        });
    });
});
