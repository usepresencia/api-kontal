import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { routingSignature, secureEqual } from '@/utils/webhook-signature.js';
import { CredentialCipher } from './credential-cipher.js';
import { MetaClient } from './meta.client.js';
import { EvolutionClient } from './evolution.client.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
const values: Record<string, unknown> = {
    ENCRYPTION_KEY: 'a'.repeat(64),
    META_APP_ID: '12345',
    META_APP_SECRET: 'test-secret',
    META_CONFIG_ID: 'config',
    META_GRAPH_VERSION: 'v25.0',
    WHATSAPP_ROUTER_URL: 'https://presencia.test/api/v1',
    WHATSAPP_ROUTING_SECRET: 'r'.repeat(32),
    EVOLUTION_API_URL: 'https://evolution.test',
    EVOLUTION_API_KEY: 'server-api-key',
    EVOLUTION_WEBHOOK_SECRET: 'e'.repeat(32),
    API_PUBLIC_URL: 'https://kontal.test/api/v1',
};
const config = { get: (key: string) => values[key] } as unknown as ConfigService<Env, true>;
afterEach(() => vi.unstubAllGlobals());
it('cifra por contexto de empresa/conexão, com IV aleatório e autenticação', () => {
    const cipher = new CredentialCipher(config);
    const a = cipher.encrypt('token-confidencial', 'company-a:conn');
    expect(a).not.toContain('token-confidencial');
    expect(cipher.decrypt(a, 'company-a:conn')).toBe('token-confidencial');
    expect(() => cipher.decrypt(a, 'company-b:conn')).toThrow();
    expect(cipher.encrypt('token-confidencial', 'company-a:conn')).not.toBe(a);
    expect(secureEqual('abc', 'abc')).toBe(true);
    expect(secureEqual('abc', 'abcd')).toBe(false);
    expect(routingSignature('secret', '123', Buffer.from('payload'))).not.toBe(
        routingSignature('secret', '124', Buffer.from('payload')),
    );
});
it.each(['00000', 'wrong-app'])('rejeita token Meta de outro app: %s', async app => {
    const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: 'secret-token' }))
        .mockResolvedValueOnce(
            Response.json({
                data: {
                    app_id: app,
                    is_valid: true,
                    scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
                },
            }),
        );
    vi.stubGlobal('fetch', request);
    await expect(new MetaClient(config).identify('code', '123456', '999999')).rejects.toMatchObject(
        { code: 'WHATSAPP_PROVIDER_ERROR' },
    );
    expect(request).toHaveBeenCalledTimes(2);
});
it('não confia no ID do número fornecido pelo navegador', async () => {
    const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ access_token: 'secret-token' }))
        .mockResolvedValueOnce(
            Response.json({
                data: {
                    app_id: '12345',
                    is_valid: true,
                    scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
                },
            }),
        )
        .mockResolvedValueOnce(
            Response.json({ data: [{ id: 'other-phone', display_phone_number: '5511999999999' }] }),
        );
    vi.stubGlobal('fetch', request);
    await expect(new MetaClient(config).identify('code', '123456', '999999')).rejects.toMatchObject(
        { code: 'WHATSAPP_PROVIDER_ERROR' },
    );
    const headers = request.mock.calls[2][1].headers;
    expect(headers.Authorization).toBe('Bearer secret-token');
    expect(request.mock.calls[2][0]).toContain('appsecret_proof=');
});
it('não transporta texto livre no envio oficial de convite fora da janela', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: 'wamid.1' }] }));
    vi.stubGlobal('fetch', request);
    await new MetaClient(config).send(
        '123456',
        'secret-token',
        '5511999999999',
        'kontal_convite',
        'pt_BR',
        ['Ana', 'Empresa', 'ana@example.com', 'https://app.test/convites'],
    );
    const body = JSON.parse(request.mock.calls[0][1].body);
    expect(body.type).toBe('template');
    expect(body.template.name).toBe('kontal_convite');
    expect(request.mock.calls[0][1].redirect).toBe('error');
});
it('configura webhook isolado e nunca coloca segredo na URL do callback', async () => {
    const request = vi
        .fn()
        .mockImplementation(async () =>
            Response.json({ qrcode: { base64: 'data:image/png;base64,YQ==' } }),
        );
    vi.stubGlobal('fetch', request);
    await new EvolutionClient(config).create(
        'kontal-11111111-1111-4111-8111-111111111111',
        'https://kontal.test/api/v1/webhooks/whatsapp/evolution/id',
        'instance-secret',
    );
    const body = JSON.parse(request.mock.calls[0][1].body);
    expect(body.instanceName).toMatch(/^kontal-/);
    expect(body.webhook.headers['x-kontal-webhook-secret']).toBe('instance-secret');
    expect(body.webhook.url).not.toContain('instance-secret');
    expect(body.syncFullHistory).toBe(false);
    expect(request.mock.calls[1][0]).toContain('/webhook/set/kontal-');
    expect(
        JSON.parse(request.mock.calls[1][1].body).webhook.headers['x-kontal-webhook-secret'],
    ).toBe('instance-secret');
});
it('bloqueia operações sobre instâncias de outro produto', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(new EvolutionClient(config).qr('omni-other')).rejects.toMatchObject({
        code: 'WHATSAPP_PROVIDER_ERROR',
    });
    expect(request).not.toHaveBeenCalled();
});
it('não vaza resposta do provedor em erro', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('secret-token', { status: 401 })),
    );
    const error = await new MetaClient(config)
        .send('123456', 'secret-token', '5511999999999', 'convite', 'pt_BR', [])
        .catch(e => e);
    expect(error.message).not.toContain('secret-token');
    expect(error.code).toBe('WHATSAPP_PROVIDER_ERROR');
});
it('normaliza o telefone cadastrado e recusa valores inválidos', () => {
    expect(normalizeWhatsAppPhone('(11) 98888-7777')).toBe('5511988887777');
    expect(normalizeWhatsAppPhone(null)).toBeNull();
    expect(normalizeWhatsAppPhone('123')).toBeNull();
});

it('remove conexão ainda não pareada mesmo quando logout não está disponível', async () => {
    const request = vi
        .fn()
        .mockResolvedValueOnce(new Response('', { status: 400 }))
        .mockResolvedValueOnce(new Response('', { status: 404 }));
    vi.stubGlobal('fetch', request);
    await new EvolutionClient(config).disconnect('kontal-11111111-1111-4111-8111-111111111111');
    expect(request).toHaveBeenCalledTimes(2);
});
it('não apaga o vínculo local quando a exclusão do provedor falha', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    await expect(
        new EvolutionClient(config).disconnect('kontal-11111111-1111-4111-8111-111111111111'),
    ).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_ERROR' });
});

it('envia texto livre pela Meta com o mesmo endpoint seguro', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: 'wamid.text' }] }));
    vi.stubGlobal('fetch', request);
    expect(
        await new MetaClient(config).sendText('123456', 'secret-token', '5511999999999', 'Olá'),
    ).toBe(true);
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
        type: 'text',
        text: { body: 'Olá', preview_url: false },
    });
});
it.each([131047, 190])(
    'identifica somente recusa explícita por janela fechada (%s)',
    async code => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValue(
                    Response.json({ error: { code, message: 'secret-token' } }, { status: 400 }),
                ),
        );
        const send = new MetaClient(config).sendText(
            '123456',
            'secret-token',
            '5511999999999',
            'Olá',
        );
        if (code === 131047) expect(await send).toBe(false);
        else await expect(send).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_ERROR' });
    },
);

it('pagina templates usando apenas o cursor, sem seguir URLs externas retornadas pelo provedor', async () => {
    const request = vi
        .fn()
        .mockResolvedValueOnce(
            Response.json({
                data: [],
                paging: {
                    next: 'https://attacker.test/?access_token=secret',
                    cursors: { after: 'cursor-safe' },
                },
            }),
        )
        .mockResolvedValueOnce(Response.json({ data: [] }));
    vi.stubGlobal('fetch', request);
    await new MetaClient(config).templates('999999', 'secret-token');
    expect(request).toHaveBeenCalledTimes(2);
    expect(
        request.mock.calls.every(call => String(call[0]).startsWith('https://graph.facebook.com/')),
    ).toBe(true);
    expect(request.mock.calls[1][0]).toContain('after=cursor-safe');
    expect(request.mock.calls[1][0]).not.toContain('secret-token');
});
it('edita template pelo ID em uma requisição e restringe exclusão ao ID e nome', async () => {
    const request = vi.fn().mockImplementation(async () => Response.json({ success: true }));
    vi.stubGlobal('fetch', request);
    await new MetaClient(config).updateTemplate('123456789', 'secret-token', 'UTILITY', [
        { type: 'BODY', text: 'Mensagem' },
    ]);
    expect(request.mock.calls[0][0]).toContain('/123456789?');
    expect(request.mock.calls[0][1].method).toBe('POST');
    await new MetaClient(config).deleteTemplate(
        '999999',
        'secret-token',
        '123456789',
        'kontal_company_template',
    );
    expect(request.mock.calls[1][0]).toContain('hsm_id=123456789');
    expect(request.mock.calls[1][0]).toContain('name=kontal_company_template');
});
it('não repete falhas de autenticação ao solicitar QR Code', async () => {
    const request = vi.fn().mockImplementation(async () => new Response('', { status: 401 }));
    vi.stubGlobal('fetch', request);
    await expect(
        new EvolutionClient(config).qr('kontal-11111111-1111-4111-8111-111111111111'),
    ).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_ERROR' });
    expect(request).toHaveBeenCalledOnce();
});
it('aguarda brevemente o QR da Evolution quando a instância ainda está inicializando', async () => {
    const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ count: 0 }))
        .mockResolvedValueOnce(Response.json({ base64: 'data:image/png;base64,YQ==' }));
    vi.stubGlobal('fetch', request);
    expect(
        await new EvolutionClient(config).qr('kontal-11111111-1111-4111-8111-111111111111'),
    ).toBe('data:image/png;base64,YQ==');
    expect(request).toHaveBeenCalledTimes(2);
});

it('envia os botões do template Evolution pelo endpoint interativo com identificador estável', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ key: { id: 'message-id' } }));
    vi.stubGlobal('fetch', fetcher);
    await new EvolutionClient(config).sendTemplate(
        'kontal-11111111-1111-4111-8111-111111111111',
        '5511999999999',
        {
            templateId: 'local-template',
            body: 'Olá Ana',
            header: 'Convite',
            footer: 'Kontal',
            buttons: [{ type: 'QUICK_REPLY', text: 'Recebido' }],
        },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, request] = fetcher.mock.calls[0];
    expect(url).toContain('/message/sendButtons/kontal-');
    expect(JSON.parse(request.body)).toEqual({
        number: '5511999999999',
        title: 'Convite',
        description: 'Olá Ana',
        footer: 'Kontal',
        buttons: [{ type: 'reply', displayText: 'Recebido', id: 'kontal:local-template:0' }],
    });
});
it('template Evolution com botão de site leva a imagem de prévia pela URL, sem baixar nem converter', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ key: { id: 'message-id' } }));
    vi.stubGlobal('fetch', fetcher);
    await new EvolutionClient(config).sendTemplate(
        'kontal-11111111-1111-4111-8111-111111111111',
        '5511999999999',
        {
            templateId: 'local-template',
            body: 'Olá Ana',
            header: null,
            footer: null,
            buttons: [{ type: 'URL', text: 'Pagar', url: 'https://app.test/pagar/x' }],
            previewImageUrl: 'https://app.test/og.png',
        },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.parse(fetcher.mock.calls[0][1].body).thumbnailUrl).toBe('https://app.test/og.png');
});
it('template Evolution sem botão preserva cabeçalho, corpo e rodapé em um único texto', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ key: { id: 'message-id' } }));
    vi.stubGlobal('fetch', fetcher);
    await new EvolutionClient(config).sendTemplate(
        'kontal-11111111-1111-4111-8111-111111111111',
        '5511999999999',
        { templateId: 'local', body: 'Corpo', header: 'Título', footer: 'Fim', buttons: [] },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
        number: '5511999999999',
        text: 'Título\n\nCorpo\n\nFim',
    });
});
it('template Evolution com mídia usa base64 privado e não envia uma segunda mensagem de texto', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ key: { id: 'message-id' } }));
    vi.stubGlobal('fetch', fetcher);
    await new EvolutionClient(config).sendTemplate(
        'kontal-11111111-1111-4111-8111-111111111111',
        '5511999999999',
        {
            templateId: 'local',
            body: 'Corpo',
            header: null,
            footer: null,
            buttons: [],
            media: { format: 'DOCUMENT', mimetype: 'application/pdf', base64: 'JVBERi0=' },
        },
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toContain('/message/sendMedia/');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
        mediatype: 'document',
        media: 'JVBERi0=',
        caption: 'Corpo',
    });
});
