import type { MessageDelivery } from '@/domain/notifications/message-delivery.repository.interface.js';
import { greetingFor, notificationEmailVariables } from './notification-email-variables.js';

const now = new Date('2026-11-17T15:00:00.000Z');
const links = {
    actionUrl: 'https://k.test/home',
    actionText: 'Acessar o Kontal',
    preferencesUrl: 'https://k.test/p',
};
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const row = (patch: Partial<MessageDelivery>): MessageDelivery =>
    ({
        id: 'f118cc40-a152-4768-bec7-7219c5e60f51',
        type: 'PAYABLE_DUE',
        title: 'Conta a pagar vence em 3 dias',
        description: 'DARF - SIMPLES NACIONAL Ref.: nov/2026 · R$ 86,05',
        company: { isActive: true, name: 'Presencia Ltda' },
        amount: null,
        expirationSnapshot: day('2026-11-20'),
        titleRecord: {
            status: 'OPEN',
            description: 'DARF - SIMPLES NACIONAL Ref.: nov/2026',
            amount: 86.05,
            expirationDate: day('2026-11-20'),
            partyName: 'DAS MEI',
            partySocialReason: 'Receita Federal',
        },
        ...patch,
    }) as MessageDelivery;

const member = (patch: Partial<MessageDelivery>) =>
    notificationEmailVariables(row(patch), { name: 'Cesar', audience: 'member', ...links }, now);
const client = (patch: Partial<MessageDelivery>) =>
    notificationEmailVariables(
        row(patch),
        { name: 'Acme Comércio', audience: 'client', ...links },
        now,
    );

describe('conta a pagar que vence em breve, para o membro', () => {
    const vars = member({});

    it('não repete a descrição: cada bloco diz uma coisa', () => {
        expect(vars).toMatchObject({
            titulo_notificacao: 'Conta a pagar vence em 3 dias',
            resumo_notificacao: 'DARF - SIMPLES NACIONAL Ref.: nov/2026 vence em 20/11/2026.',
            mensagem:
                'Passando para lembrar: a conta de R$ 86,05 com Receita Federal vence em 3 dias (20/11/2026). Se o pagamento já está programado, pode ficar tranquilo. Se ainda não, dá tempo de resolver pelo Kontal.',
            titulo_detalhes: 'DETALHES DO TÍTULO',
            detalhes:
                'Fornecedor: Receita Federal (DAS MEI) · Valor: R$ 86,05 · Vencimento: 20/11/2026 · Empresa: Presencia Ltda',
            preheader: 'R$ 86,05 com Receita Federal vence em 3 dias (20/11/2026).',
            nome: 'Cesar',
            categoria_notificacao: 'CONTA A PAGAR',
            status_notificacao: 'A VENCER',
        });
        const texts = [vars.resumo_notificacao, vars.mensagem, vars.detalhes, vars.preheader];
        expect(new Set(texts).size).toBe(4);
    });

    it('fala "hoje" e "amanhã" em vez de contar dias', () => {
        expect(
            member({ titleRecord: { ...row({}).titleRecord!, expirationDate: day('2026-11-17') } })
                .mensagem,
        ).toContain('vence hoje');
        expect(
            member({ titleRecord: { ...row({}).titleRecord!, expirationDate: day('2026-11-18') } })
                .mensagem,
        ).toContain('vence amanhã (18/11/2026)');
    });
});

describe('outros avisos ao membro', () => {
    it('atraso diz há quanto tempo venceu e sugere registrar a baixa', () => {
        const vars = member({
            type: 'PAYABLE_OVERDUE',
            titleRecord: { ...row({}).titleRecord!, expirationDate: day('2026-11-14') },
        });
        expect(vars.mensagem).toBe(
            'A conta de R$ 86,05 com Receita Federal venceu há 3 dias (14/11/2026) e ainda aparece em aberto. Se você já pagou, registre a baixa no Kontal para manter tudo em dia.',
        );
        expect(vars.resumo_notificacao).toBe(
            'DARF - SIMPLES NACIONAL Ref.: nov/2026 venceu em 14/11/2026.',
        );
    });

    it('recebimento confirmado usa o valor e a data do pagamento', () => {
        const vars = member({
            type: 'RECEIVABLE_RECEIVED',
            amount: 600,
            expirationSnapshot: day('2026-11-13'),
            titleRecord: {
                ...row({}).titleRecord!,
                partyName: 'Acme Comércio',
                partySocialReason: 'Acme Comércio',
                status: 'SETTLED',
            },
        });
        expect(vars.mensagem).toBe(
            'Boa notícia: o recebimento de R$ 600,00 de Acme Comércio foi registrado em 13/11/2026.',
        );
        expect(vars.detalhes).toBe(
            'Cliente: Acme Comércio · Valor: R$ 600,00 · Recebido em: 13/11/2026 · Empresa: Presencia Ltda',
        );
    });

    it('título criado avisa o registro novo', () => {
        expect(member({ type: 'PAYABLE_CREATED' }).mensagem).toBe(
            'Uma nova conta a pagar foi registrada: R$ 86,05 para Receita Federal, com vencimento em 20/11/2026.',
        );
    });

    it('aviso sem título mantém o texto do aviso e não inventa detalhes', () => {
        const vars = member({
            type: 'INFO',
            title: 'Período fechado',
            description: 'O período de outubro foi fechado.',
            titleRecord: null,
        });
        expect(vars.mensagem).toBe('O período de outubro foi fechado.');
        expect(vars.titulo_detalhes).toBe('DETALHES');
        expect(vars.detalhes).toBe('Empresa: Presencia Ltda');
    });
});

describe('movimentação do banco pendente, para o dono', () => {
    it('sem título, usa o texto do aviso e a categoria de movimentação', () => {
        const vars = member({
            type: 'MOVEMENT_PENDING',
            title: 'Movimentação do banco aguardando decisão',
            description: 'Pagador não identificado · R$ 150,00 · não achamos o pagador',
            titleId: null,
            titleRecord: null,
        });
        expect(vars.categoria_notificacao).toBe('MOVIMENTAÇÃO');
        expect(vars.status_notificacao).toBe('PENDENTE');
        expect(vars.mensagem).toBe('Pagador não identificado · R$ 150,00 · não achamos o pagador');
        expect(vars.detalhes).toBe('Empresa: Presencia Ltda');
    });
});

describe('avisos ao cliente', () => {
    it('lembrete fala em nome da empresa e oferece um caminho', () => {
        const vars = client({
            type: 'RECEIVABLE_DUE',
            titleRecord: {
                ...row({}).titleRecord!,
                description: 'Mensalidade de novembro',
                amount: 1250,
            },
        });
        expect(vars.mensagem).toBe(
            'Passando para lembrar que o pagamento de R$ 1.250,00 para Presencia Ltda, referente a Mensalidade de novembro, vence em 3 dias (20/11/2026). Se você já pagou, é só desconsiderar este aviso.',
        );
        expect(vars.detalhes).toBe(
            'Referente a: Mensalidade de novembro · Valor: R$ 1.250,00 · Vencimento: 20/11/2026 · Empresa: Presencia Ltda',
        );
        expect(vars.nome).toBe('Acme Comércio');
    });

    it('atraso pede para desconsiderar se já pagou e indica com quem falar', () => {
        const vars = client({
            type: 'RECEIVABLE_OVERDUE',
            titleRecord: {
                ...row({}).titleRecord!,
                description: 'Mensalidade',
                expirationDate: day('2026-11-14'),
            },
        });
        expect(vars.mensagem).toBe(
            'O pagamento de R$ 86,05 para Presencia Ltda, referente a Mensalidade, venceu em 14/11/2026 e ainda não consta como recebido. Se você já pagou, desconsidere este aviso; se precisar de algo, é só entrar em contato com Presencia Ltda.',
        );
    });
});

describe('saudação por horário de São Paulo', () => {
    // São Paulo é UTC-3 o ano todo: 09:00 UTC = 06:00 em São Paulo.
    const at = (utc: string) => greetingFor(new Date(`2026-11-17T${utc}:00.000Z`));

    it.each([
        ['08:59', 'Boa noite'],
        ['09:00', 'Bom dia'],
        ['12:00', 'Bom dia'],
        ['14:59', 'Bom dia'],
        ['15:00', 'Bom dia'],
        ['15:01', 'Boa tarde'],
        ['22:00', 'Boa tarde'],
        ['22:01', 'Boa noite'],
        ['02:30', 'Boa noite'],
    ])('às %s UTC (horário de Brasília): %s', (utc, expected) => {
        expect(at(utc)).toBe(expected);
    });

    it('vai na variável greeting, no horário do envio', () => {
        expect(member({}).greeting).toBe('Bom dia');
        const evening = notificationEmailVariables(
            row({}),
            { name: 'Cesar', audience: 'member', ...links },
            new Date('2026-11-18T01:00:00.000Z'),
        );
        expect(evening.greeting).toBe('Boa noite');
    });
});

describe('detalhes em uma informação por linha', () => {
    const label = (text: string) => `<span style="color:#5b6650;">${text}:</span>`;

    it('detalhes_html separa cada informação com quebra de linha e destaca o rótulo', () => {
        expect(member({}).detalhes_html).toBe(
            [
                `${label('Fornecedor')} Receita Federal (DAS MEI)`,
                `${label('Valor')} R$ 86,05`,
                `${label('Vencimento')} 20/11/2026`,
                `${label('Empresa')} Presencia Ltda`,
            ].join('<br>'),
        );
    });

    it('detalhes continua numa linha só, para o template que ainda usa {{detalhes}}', () => {
        expect(member({}).detalhes).toBe(
            'Fornecedor: Receita Federal (DAS MEI) · Valor: R$ 86,05 · Vencimento: 20/11/2026 · Empresa: Presencia Ltda',
        );
    });

    it('escapa HTML vindo de cadastros, nos dois formatos', () => {
        const vars = member({
            titleRecord: {
                ...row({}).titleRecord!,
                partyName: 'Loja <b>"X"</b> & Cia',
                partySocialReason: null,
            },
        });
        expect(vars.detalhes_html).toContain('Loja &lt;b&gt;&quot;X&quot;&lt;/b&gt; &amp; Cia');
        expect(vars.detalhes_html).not.toContain('<b>');
    });

    it('aviso sem título também tem a versão em linhas', () => {
        const vars = member({ type: 'INFO', titleRecord: null });
        expect(vars.detalhes_html).toBe(`${label('Empresa')} Presencia Ltda`);
    });

    it('o cliente vê "Referente a" no lugar do fornecedor', () => {
        const vars = client({ type: 'RECEIVABLE_DUE' });
        expect(vars.detalhes_html?.split('<br>')[0]).toBe(
            `${label('Referente a')} DARF - SIMPLES NACIONAL Ref.: nov/2026`,
        );
    });
});

describe('quem é o fornecedor ou cliente', () => {
    it('usa a razão social na mensagem e mostra o apelido ao lado nos detalhes', () => {
        const vars = member({});
        expect(vars.mensagem).toContain('com Receita Federal');
        expect(vars.mensagem).not.toContain('DAS MEI');
        expect(vars.detalhes).toContain('Fornecedor: Receita Federal (DAS MEI)');
    });

    it('razão social igual ao nome ou ausente mantém o nome, sem repetir', () => {
        for (const partySocialReason of ['DAS MEI', null, '  ']) {
            const vars = member({
                titleRecord: { ...row({}).titleRecord!, partySocialReason },
            });
            expect(vars.mensagem).toContain('com DAS MEI');
            expect(vars.detalhes).toContain('Fornecedor: DAS MEI ·');
        }
    });

    it('sem nome do cadastro, usa a razão social sozinha', () => {
        const vars = member({
            titleRecord: { ...row({}).titleRecord!, partyName: null },
        });
        expect(vars.detalhes).toContain('Fornecedor: Receita Federal ·');
    });
});
