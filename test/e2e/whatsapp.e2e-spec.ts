import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import {
    CREDENTIAL_CIPHER,
    type ICredentialCipher,
} from '@/domain/whatsapp/credential-cipher.port.js';
import { createHmac } from 'node:crypto';
import { bearer, bearerWithClaims, useTestApp } from '@test/e2e/support/app.js';
import { createCompanyFixture } from '@test/e2e/support/fixtures.js';
import { MessageDeliveryService } from '@/application/notifications/message-delivery.service.js';
const { evolution, meta, router, mail } = vi.hoisted(() => ({
    evolution: {
        configured: vi.fn(),
        create: vi.fn(),
        setWebhook: vi.fn(),
        qr: vi.fn(),
        state: vi.fn(),
        disconnect: vi.fn(),
        send: vi.fn(),
        sendTemplate: vi.fn(),
    },
    meta: {
        configured: vi.fn(),
        templates: vi.fn(),
        createTemplate: vi.fn(),
        updateTemplate: vi.fn(),
        deleteTemplate: vi.fn(),
        uploadTemplateMedia: vi.fn(),
        identify: vi.fn(),
        activate: vi.fn(),
        health: vi.fn(),
        sendText: vi.fn(),
        send: vi.fn(),
    },
    router: { claim: vi.fn(), release: vi.fn() },
    mail: { send: vi.fn() },
}));
vi.hoisted(() =>
    Object.assign(process.env, {
        KONTAL_WEB_URL: 'https://app.kontal.test',
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        EVOLUTION_WEBHOOK_SECRET: 'e'.repeat(32),
        WHATSAPP_ROUTING_SECRET: 'r'.repeat(32),
        ENCRYPTION_KEY: 'a'.repeat(64),
        META_APP_ID: '12345',
        META_APP_SECRET: 'test-secret',
        META_CONFIG_ID: 'config',
    }),
);
vi.mock('@/infrastructure/whatsapp/evolution.client.js', () => ({
    EvolutionClient: class {
        configured = evolution.configured;
        create = evolution.create;
        setWebhook = evolution.setWebhook;
        qr = evolution.qr;
        state = evolution.state;
        disconnect = evolution.disconnect;
        send = evolution.send;
        sendTemplate = evolution.sendTemplate;
    },
}));
vi.mock('@/infrastructure/whatsapp/meta.client.js', () => ({
    MetaClient: class {
        configured = meta.configured;
        templates = meta.templates;
        createTemplate = meta.createTemplate;
        updateTemplate = meta.updateTemplate;
        deleteTemplate = meta.deleteTemplate;
        uploadTemplateMedia = meta.uploadTemplateMedia;
        identify = meta.identify;
        activate = meta.activate;
        health = meta.health;
        sendText = meta.sendText;
        send = meta.send;
    },
}));
vi.mock('@/infrastructure/whatsapp/product-router.client.js', () => ({
    ProductRouterClient: class {
        claim = router.claim;
        release = router.release;
    },
}));
vi.mock('@/infrastructure/notifications/mailtrap-email.transport.js', () => ({
    MailtrapEmailTransport: class {
        assertReady() {}
        send = mail.send;
    },
}));
const { api, db, resolve } = useTestApp();
const C = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';
beforeEach(async () => {
    vi.resetAllMocks();
    evolution.configured.mockReturnValue(true);
    meta.configured.mockReturnValue(true);
    meta.templates.mockResolvedValue([]);
    evolution.create.mockResolvedValue('data:image/png;base64,YQ==');
    evolution.qr.mockResolvedValue('data:image/png;base64,Yg==');
    evolution.state.mockResolvedValue({ connected: true, phone: '5511999999999', name: 'Empresa' });
    meta.identify.mockResolvedValue({
        token: 'secret-token',
        phoneId: '123456',
        wabaId: '999999',
        phone: '5511999999999',
        name: 'Empresa',
    });
    meta.activate.mockResolvedValue({
        connected: true,
        canSend: true,
        blockers: [],
        qualityRating: 'GREEN',
    });
    meta.sendText.mockResolvedValue(true);
    meta.health.mockResolvedValue({
        connected: true,
        canSend: true,
        blockers: [],
        qualityRating: 'GREEN',
    });
    await createCompanyFixture(db(), { id: C });
    await createCompanyFixture(db(), { id: D });
});
async function start() {
    return api()
        .post('/api/v1/company/whatsapp/evolution/start')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .expect(200);
}
it('exige autenticação e proprietário, permitindo consulta para membro', async () => {
    await api().get('/api/v1/company/whatsapp').set('X-Tenant-Id', C).expect(401);
    const operational = await bearerWithClaims('member', {
        kontalMemberships: [{ companyId: C, role: 'OPERATIONAL' }],
    });
    await api()
        .post('/api/v1/company/whatsapp/evolution/start')
        .set(operational)
        .set('X-Tenant-Id', C)
        .expect(403);
    await api().get('/api/v1/company/whatsapp').set(operational).set('X-Tenant-Id', C).expect(200);
    expect(evolution.create).not.toHaveBeenCalled();
});
it('separa produto e empresa, e não expõe credenciais na listagem', async () => {
    const { body } = await start();
    const row = await db().whatsAppConnection.findUniqueOrThrow({ where: { companyId: C } });
    expect(evolution.create).toHaveBeenCalledWith(
        `kontal-${row.id}`,
        `https://api.kontal.test/api/v1/webhooks/whatsapp/evolution/${row.id}`,
        expect.stringMatching(/^[a-f0-9]{64}$/),
    );
    expect(body.connectionId).toBe(row.id);
    const list = await api()
        .get('/api/v1/company/whatsapp')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(JSON.stringify(list.body)).not.toContain('tokenCiphertext');
    expect(JSON.stringify(list.body)).not.toContain('instanceName');
    await api()
        .post(`/api/v1/company/whatsapp/${row.id}/refresh`)
        .set(await bearer('admin'))
        .set('X-Tenant-Id', D)
        .expect(404);
    expect(evolution.state).not.toHaveBeenCalled();
});
it('verifica o segredo por instância e confirma o estado diretamente no provedor', async () => {
    const { body } = await start();
    const callback = `/api/v1/webhooks/whatsapp/evolution/${body.connectionId}`;
    await api()
        .post(callback)
        .send({
            event: 'connection.update',
            instance: `kontal-${body.connectionId}`,
            data: { state: 'open' },
        })
        .expect(401);
    const signature = createHmac('sha256', 'e'.repeat(32))
        .update(`kontal:${C}:${body.connectionId}`)
        .digest('hex');
    await api()
        .post(callback)
        .set('x-kontal-webhook-secret', signature)
        .send({ event: 'connection.update', instance: 'omni-other', data: { state: 'open' } })
        .expect(401);
    await api()
        .post(callback)
        .set('x-kontal-webhook-secret', signature)
        .send({
            event: 'connection.update',
            instance: `kontal-${body.connectionId}`,
            data: { state: 'open' },
        })
        .expect(200);
    expect(
        (await db().whatsAppConnection.findUniqueOrThrow({ where: { companyId: C } })).status,
    ).toBe('CONNECTED');
});
it('Meta usa autorização de uso único e registra a reserva no produto compartilhado', async () => {
    const auth = await bearer('admin');
    const { body } = await api()
        .post('/api/v1/company/whatsapp/meta/authorize')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    const data = {
        connectionId: body.connectionId,
        state: body.state,
        code: 'oauth-code',
        phoneNumberId: '123456',
        wabaId: '999999',
    };
    await api()
        .post('/api/v1/company/whatsapp/meta/connect')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...data, state: '0'.repeat(64) })
        .expect(403);
    expect(meta.identify).not.toHaveBeenCalled();
    const connected = await api()
        .post('/api/v1/company/whatsapp/meta/connect')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send(data)
        .expect(200);
    expect(connected.body.status).toBe('CONNECTED');
    expect(router.claim).toHaveBeenCalledWith(body.connectionId, C, '123456', '999999');
    const row = await db().whatsAppConnection.findUniqueOrThrow({ where: { companyId: C } });
    expect(row.tokenCiphertext).not.toContain('secret-token');
    await api()
        .post('/api/v1/company/whatsapp/meta/connect')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send(data)
        .expect(403);
    expect(meta.identify).toHaveBeenCalledTimes(1);
    expect(
        (await db().whatsAppConnection.findUniqueOrThrow({ where: { companyId: C } })).status,
    ).toBe('CONNECTED');
});
it('webhook Meta exige assinatura, prazo e conexão exata mesmo com número válido', async () => {
    const row = await db().whatsAppConnection.create({
        data: {
            companyId: C,
            provider: 'META',
            phoneNumberId: '123456',
            wabaId: '999999',
            tokenCiphertext: 'unused',
        },
    });
    const body = {
        product: 'KONTAL',
        purpose: 'META_WEBHOOK',
        connectionId: D,
        entry: [
            { id: '999999', changes: [{ value: { metadata: { phone_number_id: '123456' } } }] },
        ],
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify(body);
    const signature = createHmac('sha256', 'r'.repeat(32))
        .update(timestamp)
        .update('.')
        .update(raw)
        .digest('hex');
    await api()
        .post('/api/v1/webhooks/whatsapp/meta')
        .set('Content-Type', 'application/json')
        .send(raw)
        .expect(401);
    await api()
        .post('/api/v1/webhooks/whatsapp/meta')
        .set('Content-Type', 'application/json')
        .set('x-product-timestamp', timestamp)
        .set('x-product-signature', signature)
        .send(raw)
        .expect(200);
    expect(meta.health).not.toHaveBeenCalled();
    expect(row.id).not.toBe(D);
});
it('convite WhatsApp dispensa opt-in do destinatário e só envia ao telefone do convite após consumir a outbox', async () => {
    await start();
    const row = await db().whatsAppConnection.update({
        where: { companyId: C },
        data: { status: 'CONNECTED', canSend: true },
    });
    const target = await db().user.create({
        data: {
            firebaseUid: 'target',
            email: 'target@example.test',
            name: 'Pessoa',
            phone: '11988887777',
        },
    });
    await db().notificationPreference.create({
        data: { userId: target.id, type: 'INVITATION_RECEIVED', whatsapp: false, email: true },
    });
    const response = await api()
        .post('/api/v1/company/invitations')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .send({
            email: target.email,
            role: 'OPERATIONAL',
            deliveryChannels: ['WHATSAPP'],
            phone: '(11) 98888-7777',
        })
        .expect(201);
    expect(response.body.deliveryStatus).toBe('PENDING');
    expect(evolution.send).not.toHaveBeenCalled();
    const delivery = await db().notificationDelivery.findFirstOrThrow({
        where: { invitationId: response.body.id },
    });
    await resolve(MessageDeliveryService).deliver(delivery.id);
    expect(evolution.send).toHaveBeenCalledWith(
        row.instanceName,
        '5511988887777',
        expect.stringContaining('https://app.kontal.test/convites'),
    );
    expect(
        (await db().companyInvitation.findUniqueOrThrow({ where: { id: response.body.id } }))
            .deliveryStatus,
    ).toBe('SENT');
    await resolve(MessageDeliveryService).deliver(delivery.id);
    expect(evolution.send).toHaveBeenCalledTimes(1);
});
it('exige um WhatsApp válido no convite e recusa o envio sem ele', async () => {
    await start();
    await db().whatsAppConnection.update({
        where: { companyId: C },
        data: { status: 'CONNECTED', canSend: true },
    });
    const auth = await bearer('admin');
    await api()
        .post('/api/v1/company/invitations')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({
            email: 'new@example.test',
            role: 'OPERATIONAL',
            deliveryChannels: ['WHATSAPP'],
            phone: '123',
        })
        .expect(400);
    await api()
        .post('/api/v1/company/invitations')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ email: 'new@example.test', role: 'OPERATIONAL', deliveryChannels: ['WHATSAPP'] })
        .expect(400);
    expect(await db().companyInvitation.count()).toBe(0);
});
it('revogar a preferência antes do consumo cancela notificações automáticas', async () => {
    const auth = await bearer('admin');
    await api().get('/api/v1/auth/me').set(auth).expect(200);
    const user = await db().user.findUniqueOrThrow({ where: { firebaseUid: 'uid-admin' } });
    const row = await db().notificationDelivery.create({
        data: {
            eventId: 'event-1',
            userId: user.id,
            companyId: C,
            type: 'INFO',
            channel: 'WHATSAPP',
            title: 'Evento',
            description: 'Privado',
        },
    });
    await resolve(MessageDeliveryService).deliver(row.id);
    expect(
        (await db().notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).status,
    ).toBe('CANCELLED');
    expect(evolution.send).not.toHaveBeenCalled();
});
it('preferências são da identidade autenticada e exigem telefone para consentimento WhatsApp', async () => {
    const auth = await bearer('admin');
    const values = ['INFO', 'INVITATION_RECEIVED', 'INVITATION_ACCEPTED'].map(type => ({
        type,
        inApp: true,
        email: false,
        whatsapp: true,
    }));
    await api()
        .put('/api/v1/notifications/preferences')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ preferences: values, userId: 'someone-else' })
        .expect(400);
    await api()
        .put('/api/v1/notifications/preferences')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ preferences: values })
        .expect(400);
});

async function metaConnection() {
    const cipher = resolve<ICredentialCipher>(CREDENTIAL_CIPHER);
    const row = await db().whatsAppConnection.create({
        data: {
            companyId: C,
            provider: 'META',
            phoneNumberId: '123456',
            wabaId: '999999',
            status: 'CONNECTED',
            canSend: true,
        },
    });
    await db().whatsAppConnection.update({
        where: { id: row.id },
        data: { tokenCiphertext: cipher.encrypt('secret-token', `${C}:${row.id}`) },
    });
    return row;
}
async function inbound(
    connectionId: string,
    from: string,
    timestamp: number,
    field = 'messages',
    signatureValid = true,
) {
    const body = JSON.stringify({
        product: 'KONTAL',
        purpose: 'META_WEBHOOK',
        connectionId,
        entry: [
            {
                id: '999999',
                changes: [
                    {
                        field,
                        value: {
                            metadata: { phone_number_id: '123456' },
                            messages: [
                                {
                                    id: 'wamid.inbound',
                                    from,
                                    timestamp: String(timestamp),
                                    type: 'text',
                                },
                            ],
                        },
                    },
                ],
            },
        ],
    });
    const time = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', 'r'.repeat(32))
        .update(time)
        .update('.')
        .update(body)
        .digest('hex');
    return api()
        .post('/api/v1/webhooks/whatsapp/meta')
        .set('Content-Type', 'application/json')
        .set('x-product-timestamp', time)
        .set('x-product-signature', signatureValid ? signature : '0'.repeat(64))
        .send(body);
}
it('mensagem recebida assinada abre janela somente para seu destinatário e não retrocede com reentrega antiga', async () => {
    const row = await metaConnection();
    const now = Math.floor(Date.now() / 1000);
    const phone = '5511988887777';
    await inbound(row.id, phone, now - 3600).then(r => expect(r.status).toBe(200));
    await inbound(row.id, phone, now - 7200).then(r => expect(r.status).toBe(200));
    expect(
        (
            await db().whatsAppCustomerWindow.findUniqueOrThrow({
                where: {
                    connectionId_recipientPhone: { connectionId: row.id, recipientPhone: phone },
                },
            })
        ).lastInboundAt.getTime(),
    ).toBe((now - 3600) * 1000);
    await boundNotice(row.id);
    const service = resolve(WhatsAppSenderService);
    await service.send(C, '11988887777', 'notification', 'Dentro da janela', NOTICE_FIELDS);
    expect(meta.sendText).toHaveBeenCalledWith('123456', 'secret-token', phone, 'Dentro da janela');
    expect(meta.send).not.toHaveBeenCalled();
    await service.send(C, '11977776666', 'notification', 'Sem histórico', NOTICE_FIELDS);
    expect(meta.send).toHaveBeenCalledOnce();
    await db().whatsAppCustomerWindow.updateMany({
        data: { lastInboundAt: new Date(Date.now() - 86400_000) },
    });
    await service.send(C, '11988887777', 'notification', 'Janela encerrada', NOTICE_FIELDS);
    expect(meta.sendText).toHaveBeenCalledOnce();
    expect(meta.send).toHaveBeenCalledTimes(2);
});
it('webhook forjado, conexão divergente, eco de saída e horário futuro não abrem janela', async () => {
    const row = await metaConnection();
    const now = Math.floor(Date.now() / 1000);
    const phone = '5511988887777';
    expect((await inbound(row.id, phone, now, 'messages', false)).status).toBe(401);
    expect((await inbound(D, phone, now)).status).toBe(200);
    expect((await inbound(row.id, phone, now + 3600)).status).toBe(200);
    expect((await inbound(row.id, phone, now, 'smb_message_echoes')).status).toBe(200);
    expect(await db().whatsAppCustomerWindow.count()).toBe(0);
});
it('janela de outro tenant não autoriza texto livre e desconectar remove seu histórico', async () => {
    const row = await metaConnection();
    const other = await db().whatsAppConnection.create({
        data: { companyId: D, provider: 'META', phoneNumberId: '888888', wabaId: '777777' },
    });
    await db().whatsAppCustomerWindow.create({
        data: {
            connectionId: other.id,
            recipientPhone: '5511988887777',
            lastInboundAt: new Date(),
        },
    });
    await boundNotice(row.id);
    await resolve(WhatsAppSenderService).send(
        C,
        '11988887777',
        'notification',
        'Isolado',
        NOTICE_FIELDS,
    );
    expect(meta.sendText).not.toHaveBeenCalled();
    expect(meta.send).toHaveBeenCalledOnce();
    await db().whatsAppConnection.delete({ where: { id: other.id } });
    expect(await db().whatsAppCustomerWindow.count()).toBe(0);
    expect(row.companyId).toBe(C);
});

it('reavalia a janela ao consumir o convite que aguardou na fila', async () => {
    const row = await metaConnection();
    await boundInvite(row.id);
    const phone = '5511988887777';
    expect((await inbound(row.id, phone, Math.floor(Date.now() / 1000) - 60)).status).toBe(200);
    const target = await db().user.create({
        data: {
            firebaseUid: 'queued-target',
            email: 'queued@example.test',
            name: 'Pessoa',
            phone: '11988887777',
        },
    });
    const response = await api()
        .post('/api/v1/company/invitations')
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .send({
            email: target.email,
            role: 'OPERATIONAL',
            deliveryChannels: ['WHATSAPP'],
            phone: '(11) 98888-7777',
        })
        .expect(201);
    expect(meta.sendText).not.toHaveBeenCalled();
    expect(meta.send).not.toHaveBeenCalled();
    await db().whatsAppCustomerWindow.updateMany({
        data: { lastInboundAt: new Date(Date.now() - 86400_000) },
    });
    const delivery = await db().notificationDelivery.findFirstOrThrow({
        where: { invitationId: response.body.id },
    });
    await resolve(MessageDeliveryService).deliver(delivery.id);
    expect(meta.sendText).not.toHaveBeenCalled();
    expect(meta.send).toHaveBeenCalledWith(
        '123456',
        'secret-token',
        phone,
        templatePrefix + 'convite',
        'pt_BR',
        expect.any(Array),
        undefined,
        [{ index: 0, text: expect.stringMatching(/^convites/) }],
    );
    expect(
        (await db().notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status,
    ).toBe('SENT');
});

const templatePrefix = `kontal_${C.replaceAll('-', '')}_`;
function templateFixture(patch: Record<string, unknown> = {}) {
    return {
        id: '123456789',
        name: templatePrefix + 'convite',
        language: 'pt_BR',
        category: 'UTILITY',
        status: 'APPROVED',
        bodyText: 'Olá {{1}}, acesse {{2}} com {{3}}',
        headerFormat: null,
        headerText: null,
        footerText: null,
        buttons: [{ type: 'URL', text: 'Abrir', url: 'https://app.kontal.test/{{1}}' }],
        ...patch,
    };
}
const INVITE_VARIABLES = ['RECIPIENT_NAME', 'COMPANY_NAME', 'RECIPIENT_EMAIL'] as const;
const NOTICE_FIELDS = {
    REQUEST_TITLE: 'Título',
    REQUEST_DETAIL: 'Detalhes',
    ACTION_LINK: 'https://app.kontal.test/meu-perfil',
};
/** Mapeamento e links de um template da Meta, como o editor grava ao salvar. */
async function seedMapping(
    templateId: string,
    variables: readonly string[],
    links: { buttonIndex: number; source: 'ACTION_LINK' | 'PAYMENT_LINK' }[] = [],
) {
    await db().whatsAppTemplateVariable.createMany({
        data: variables.map((source, index) => ({
            companyId: C,
            templateId,
            position: index + 1,
            source: source as never,
        })),
    });
    if (links.length)
        await db().whatsAppTemplateButtonLink.createMany({
            data: links.map(link => ({ companyId: C, templateId, ...link })),
        });
}
/** Template de notificação da Meta vinculado à conexão, com o corpo mapeado. */
async function boundNotice(connectionId: string) {
    const notice = templateFixture({
        id: '555555555',
        name: templatePrefix + 'aviso',
        bodyText: '{{1}} {{2}} {{3}}',
        buttons: [],
    });
    meta.templates.mockResolvedValue([notice]);
    await seedMapping(notice.id, ['REQUEST_TITLE', 'REQUEST_DETAIL', 'ACTION_LINK']);
    await db().whatsAppTemplateBinding.create({
        data: {
            connectionId,
            purpose: 'notification',
            templateId: notice.id,
            name: notice.name,
            language: 'pt_BR',
        },
    });
}
/** Template de convite da Meta vinculado à conexão, com o corpo e o botão mapeados. */
async function boundInvite(connectionId: string) {
    const invite = templateFixture();
    meta.templates.mockResolvedValue([invite]);
    await seedMapping(invite.id, INVITE_VARIABLES, [{ buttonIndex: 0, source: 'ACTION_LINK' }]);
    await db().whatsAppTemplateBinding.create({
        data: {
            connectionId,
            purpose: 'invitation',
            templateId: invite.id,
            name: invite.name,
            language: 'pt_BR',
        },
    });
}
const draftFixture = () => ({
    name: 'convite',
    language: 'pt_BR',
    category: 'UTILITY',
    bodyText: 'Olá {{1}}, acesse {{2}} com {{3}}',
    bodyExamples: ['Ana', 'Empresa', 'ana@example.test'],
    buttons: [{ type: 'URL', text: 'Abrir', link: 'ACTION_LINK' }],
    variables: INVITE_VARIABLES.map(source => ({ source })),
});
it('templates exigem proprietário e usam somente o WABA e namespace da empresa autenticada', async () => {
    await metaConnection();
    meta.templates.mockResolvedValue([
        templateFixture(),
        templateFixture({ id: '777777777', name: 'presencia_segredo' }),
        templateFixture({ id: '888888888', name: `kontal_${D.replaceAll('-', '')}_outro` }),
    ]);
    const operational = await bearerWithClaims('member', {
        kontalMemberships: [{ companyId: C, role: 'OPERATIONAL' }],
    });
    await api()
        .get('/api/v1/company/whatsapp/templates')
        .set(operational)
        .set('X-Tenant-Id', C)
        .expect(403);
    const auth = await bearer('admin');
    const list = await api()
        .get('/api/v1/company/whatsapp/templates?page=1&pageSize=10')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(list.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        items: [expect.objectContaining({ name: 'convite' })],
    });
    expect(meta.templates).toHaveBeenCalledWith('999999', 'secret-token');
    await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), wabaId: 'outro' })
        .expect(400);
    await api()
        .delete('/api/v1/company/whatsapp/templates/888888888')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(404);
    expect(meta.deleteTemplate).not.toHaveBeenCalled();
});
it('cria e edita template sem excluir a versão anterior antes da resposta da Meta', async () => {
    await metaConnection();
    const auth = await bearer('admin');
    meta.createTemplate.mockResolvedValue({ id: '123456789', status: 'PENDING' });
    await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send(draftFixture())
        .expect(201);
    expect(meta.createTemplate).toHaveBeenCalledWith(
        '999999',
        'secret-token',
        templatePrefix + 'convite',
        'pt_BR',
        'UTILITY',
        expect.arrayContaining([
            expect.objectContaining({
                type: 'BODY',
                example: { body_text: [draftFixture().bodyExamples] },
            }),
        ]),
    );
    meta.templates.mockResolvedValue([templateFixture()]);
    meta.updateTemplate.mockRejectedValueOnce(new Error('Meta unavailable'));
    await api()
        .put('/api/v1/company/whatsapp/templates/123456789')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send(draftFixture())
        .expect(500);
    expect(meta.deleteTemplate).not.toHaveBeenCalled();
    await api()
        .put('/api/v1/company/whatsapp/templates/123456789')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), name: 'trocar_nome' })
        .expect(400);
});
it('usa seleção por empresa nos envios e bloqueia template pausado após a seleção', async () => {
    await metaConnection();
    const auth = await bearer('admin');
    meta.templates.mockResolvedValue([templateFixture()]);
    await seedMapping('123456789', INVITE_VARIABLES, [{ buttonIndex: 0, source: 'ACTION_LINK' }]);
    await api()
        .put('/api/v1/company/whatsapp/templates/bindings/invitation')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ templateId: '123456789' })
        .expect(204);
    await resolve(WhatsAppSenderService).send(C, '11988887777', 'invitation', 'Texto', {
        RECIPIENT_NAME: 'Ana',
        COMPANY_NAME: 'Empresa',
        RECIPIENT_EMAIL: 'ana@example.test',
        ACTION_LINK: 'https://app.kontal.test/convites/abc',
    });
    expect(meta.send).toHaveBeenCalledWith(
        '123456',
        'secret-token',
        '5511988887777',
        templatePrefix + 'convite',
        'pt_BR',
        expect.any(Array),
        undefined,
        [{ index: 0, text: 'convites/abc' }],
    );
    meta.send.mockClear();
    meta.templates.mockResolvedValue([templateFixture({ status: 'PAUSED' })]);
    await expect(
        resolve(WhatsAppSenderService).send(C, '11988887777', 'invitation', 'Texto', {}),
    ).rejects.toMatchObject({ code: 'TEMPLATE_UNFILLED' });
    expect(meta.send).not.toHaveBeenCalled();
});
it('mídia de cabeçalho pertence à conexão e o handle do provedor não é exposto', async () => {
    const row = await metaConnection();
    const auth = await bearer('admin');
    meta.uploadTemplateMedia.mockResolvedValue('handle-privado');
    meta.createTemplate.mockResolvedValue({ id: '123456789', status: 'PENDING' });
    const upload = await api()
        .post('/api/v1/company/whatsapp/templates/media')
        .set(auth)
        .set('X-Tenant-Id', C)
        .attach('file', Buffer.from([255, 216, 255, 1, 2, 3]), {
            filename: 'sample.jpg',
            contentType: 'image/jpeg',
        })
        .expect(200);
    expect(JSON.stringify(upload.body)).not.toContain('handle-privado');
    const foreign = await db().whatsAppConnection.create({
        data: { companyId: D, provider: 'META' },
    });
    const media = await db().whatsAppTemplateMedia.create({
        data: { connectionId: foreign.id, handle: 'foreign-handle', format: 'IMAGE' },
    });
    await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), header: { format: 'IMAGE', mediaId: media.id } })
        .expect(400);
    await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), header: { format: 'IMAGE', mediaId: upload.body.mediaId } })
        .expect(201);
    expect(meta.createTemplate).toHaveBeenLastCalledWith(
        '999999',
        'secret-token',
        templatePrefix + 'convite',
        'pt_BR',
        'UTILITY',
        expect.arrayContaining([
            { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['handle-privado'] } },
        ]),
    );
    expect(
        (await db().whatsAppTemplateMedia.findUniqueOrThrow({ where: { id: upload.body.mediaId } }))
            .connectionId,
    ).toBe(row.id);
});
it('retomada do QR retorna detalhes imediatamente quando o número já está conectado', async () => {
    const first = await start();
    const response = await api()
        .post(`/api/v1/company/whatsapp/${first.body.connectionId}/qrcode`)
        .set(await bearer('admin'))
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(response.body.qrCodeBase64).toBeNull();
    expect(response.body.connection.status).toBe('CONNECTED');
    expect(evolution.create).toHaveBeenCalledOnce();
    expect(evolution.qr).not.toHaveBeenCalled();
});

async function evolutionConnection() {
    const { body } = await start();
    return db().whatsAppConnection.update({
        where: { id: body.connectionId },
        data: { status: 'CONNECTED', canSend: true },
    });
}
it('Evolution salva modelos próprios prontos, aceita UUID e isola empresas sem chamar a Meta', async () => {
    await evolutionConnection();
    await db().whatsAppConnection.create({
        data: {
            companyId: D,
            provider: 'EVOLUTION',
            status: 'CONNECTED',
            canSend: true,
            instanceName: 'kontal-other',
        },
    });
    const auth = await bearer('admin');
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), bodyExamples: [] })
        .expect(201);
    expect(created.body).toMatchObject({
        id: expect.stringMatching(/^[a-f0-9-]{36}$/),
        status: 'READY',
    });
    const list = await api()
        .get('/api/v1/company/whatsapp/templates?status=READY&search=convite')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(list.body).toMatchObject({
        total: 1,
        items: [expect.objectContaining({ name: 'convite', status: 'READY' })],
    });
    const other = await api()
        .get('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', D)
        .expect(200);
    expect(other.body.total).toBe(0);
    await api()
        .put('/api/v1/company/whatsapp/templates/' + created.body.id)
        .set(auth)
        .set('X-Tenant-Id', D)
        .send(draftFixture())
        .expect(404);
    await api()
        .delete('/api/v1/company/whatsapp/templates/' + created.body.id)
        .set(auth)
        .set('X-Tenant-Id', D)
        .expect(404);
    expect(meta.templates).not.toHaveBeenCalled();
    expect(meta.createTemplate).not.toHaveBeenCalled();
});
it('Evolution preenche variáveis e envia botões do modelo salvo mesmo sem janela de atendimento', async () => {
    const row = await evolutionConnection();
    const auth = await bearer('admin');
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({
            ...draftFixture(),
            bodyExamples: [],
        })
        .expect(201);
    await api()
        .put('/api/v1/company/whatsapp/templates/bindings/invitation')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ templateId: created.body.id })
        .expect(204);
    await resolve(WhatsAppSenderService).send(C, '11988887777', 'invitation', 'Texto padrão', {
        RECIPIENT_NAME: 'Ana',
        COMPANY_NAME: 'Empresa',
        RECIPIENT_EMAIL: 'ana@example.test',
        ACTION_LINK: 'https://app.kontal.test/convites/abc',
    });
    expect(evolution.sendTemplate).toHaveBeenCalledWith(
        row.instanceName,
        '5511988887777',
        expect.objectContaining({
            templateId: created.body.id,
            body: 'Olá Ana, acesse Empresa com ana@example.test',
            buttons: [
                {
                    type: 'URL',
                    text: 'Abrir',
                    url: 'https://app.kontal.test/convites/abc',
                    link: 'ACTION_LINK',
                },
            ],
            // Ligada por padrão: a og.png do app vai junto do botão de site.
            previewImageUrl: 'https://app.kontal.test/og.png',
        }),
    );
    expect(evolution.send).not.toHaveBeenCalled();
    expect(meta.send).not.toHaveBeenCalled();
    expect(meta.sendText).not.toHaveBeenCalled();
    expect(await db().whatsAppCustomerWindow.count()).toBe(0);
});
it('qualquer uso pode ser vinculado pela API, e a exigência do uso vem na resposta', async () => {
    await evolutionConnection();
    const auth = await bearer('admin');
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), bodyExamples: [] })
        .expect(201);
    const bind = (use: string) =>
        api()
            .put(`/api/v1/company/whatsapp/templates/bindings/${use}`)
            .set(auth)
            .set('X-Tenant-Id', C)
            .send({ templateId: created.body.id });
    await bind('title_created').expect(204);
    await bind('invitation').expect(204);
    const refused = await bind('consent').expect(400);
    expect(refused.body.message).toMatch(/dois botões de resposta rápida/);
    await bind('nao_existe').expect(400);
    const bindings = await db().whatsAppTemplateBinding.findMany({ select: { purpose: true } });
    expect(bindings.map(b => b.purpose).sort()).toEqual(['invitation', 'title_created']);
});
it('a imagem de prévia do link pode ser desligada por template e a escolha volta na listagem', async () => {
    const row = await evolutionConnection();
    const auth = await bearer('admin');
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), bodyExamples: [], linkPreview: false })
        .expect(201);
    await api()
        .put('/api/v1/company/whatsapp/templates/bindings/invitation')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ templateId: created.body.id })
        .expect(204);
    const list = await api()
        .get('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(list.body.items[0].linkPreview).toBe(false);
    await resolve(WhatsAppSenderService).send(C, '11988887777', 'invitation', 'Texto padrão', {
        RECIPIENT_NAME: 'Ana',
        COMPANY_NAME: 'Empresa',
        RECIPIENT_EMAIL: 'ana@example.test',
        ACTION_LINK: 'https://app.kontal.test/convites/abc',
    });
    expect(evolution.sendTemplate).toHaveBeenCalledOnce();
    const sent = evolution.sendTemplate.mock.calls[0];
    expect(sent[0]).toBe(row.instanceName);
    expect(sent[2].previewImageUrl).toBeUndefined();
});
it('modelos Evolution sobrevivem à reconexão; editar mantém a seleção válida e excluir a limpa', async () => {
    let row = await evolutionConnection();
    const auth = await bearer('admin');
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), bodyExamples: [] })
        .expect(201);
    const bind = () =>
        api()
            .put('/api/v1/company/whatsapp/templates/bindings/invitation')
            .set(auth)
            .set('X-Tenant-Id', C)
            .send({ templateId: created.body.id })
            .expect(204);
    await bind();
    await api()
        .put('/api/v1/company/whatsapp/templates/' + created.body.id)
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ ...draftFixture(), name: 'convite_atualizado', bodyExamples: [] })
        .expect(200);
    // O template editado ainda leva o link do convite: o vínculo continua.
    expect(await db().whatsAppTemplateBinding.count()).toBe(1);
    await api()
        .delete('/api/v1/company/whatsapp/' + row.id)
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(204);
    row = await evolutionConnection();
    const list = await api()
        .get('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.bindings).toEqual([]);
    await bind();
    await api()
        .delete('/api/v1/company/whatsapp/templates/' + created.body.id)
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(204);
    expect(await db().whatsAppTemplateBinding.count()).toBe(0);
    expect(await db().whatsAppLocalTemplate.count()).toBe(0);
});
it('Evolution conserva mídia do modelo após expirar o upload e não retorna o conteúdo binário na listagem', async () => {
    await evolutionConnection();
    const auth = await bearer('admin');
    const media = await api()
        .post('/api/v1/company/whatsapp/templates/media')
        .set(auth)
        .set('X-Tenant-Id', C)
        .attach('file', Buffer.from([255, 216, 255, 1]), {
            filename: 'image.jpg',
            contentType: 'image/jpeg',
        })
        .expect(200);
    const created = await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({
            ...draftFixture(),
            bodyExamples: [],
            header: { format: 'IMAGE', mediaId: media.body.mediaId },
        })
        .expect(201);
    await db().whatsAppTemplateMedia.deleteMany();
    await api()
        .put('/api/v1/company/whatsapp/templates/bindings/invitation')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({ templateId: created.body.id })
        .expect(204);
    await resolve(WhatsAppSenderService).send(C, '11988887777', 'invitation', 'Texto', {
        RECIPIENT_NAME: 'Ana',
        COMPANY_NAME: 'Empresa',
        RECIPIENT_EMAIL: 'a@b.test',
        ACTION_LINK: 'https://app.kontal.test/convites/abc',
    });
    expect(evolution.sendTemplate).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.objectContaining({
            media: { format: 'IMAGE', mimetype: 'image/jpeg', base64: '/9j/AQ==' },
        }),
    );
    const list = await api()
        .get('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(JSON.stringify(list.body)).not.toContain('/9j/AQ==');
    expect(meta.uploadTemplateMedia).not.toHaveBeenCalled();
});
it('botão de site salvo com link do Kontal volta na listagem com a URL do app e o link', async () => {
    await evolutionConnection();
    const auth = await bearer('admin');
    await api()
        .post('/api/v1/company/whatsapp/templates')
        .set(auth)
        .set('X-Tenant-Id', C)
        .send({
            ...draftFixture(),
            bodyExamples: [],
            buttons: [{ type: 'URL', text: 'Pagar', link: 'PAYMENT_LINK' }],
        })
        .expect(201);
    const list = await api()
        .get('/api/v1/company/whatsapp/templates?page=1&pageSize=10')
        .set(auth)
        .set('X-Tenant-Id', C)
        .expect(200);
    expect(list.body.items[0].buttons).toEqual([
        { type: 'URL', text: 'Pagar', url: 'https://app.kontal.test/{{1}}', link: 'PAYMENT_LINK' },
    ]);
});
