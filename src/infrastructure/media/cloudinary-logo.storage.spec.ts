import type { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { CloudinaryLogoStorage } from '@/infrastructure/media/cloudinary-logo.storage.js';
import { signUploadParams } from '@/infrastructure/media/cloudinary-signature.js';

const configured = {
    CLOUDINARY_CLOUD_NAME: 'demo-cloud',
    CLOUDINARY_API_KEY: '123456789012345',
    CLOUDINARY_API_SECRET: 'test-secret',
    CLOUDINARY_UPLOAD_PRESET: 'api-kontal',
};

const makeStorage = (values: Record<string, string | undefined>) =>
    new CloudinaryLogoStorage({
        get: (key: string) => values[key],
    } as unknown as ConfigService<Env, true>);

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('CloudinaryLogoStorage.remove', () => {
    it.each(['ok', 'not found'])(
        'aceita %s e assina apenas o public_id da empresa',
        async result => {
            const request = vi.fn().mockResolvedValue(Response.json({ result }));
            vi.stubGlobal('fetch', request);
            await makeStorage(configured).remove('c1');
            const [url, options] = request.mock.calls[0];
            expect(url).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/destroy');
            expect(options.method).toBe('POST');
            const params = Object.fromEntries(options.body);
            expect(params).toMatchObject({
                public_id: 'kontal/companies/c1/logo',
                invalidate: 'true',
                api_key: configured.CLOUDINARY_API_KEY,
            });
            expect(params.signature).toBe(
                signUploadParams(
                    {
                        public_id: params.public_id,
                        timestamp: params.timestamp,
                        invalidate: params.invalidate,
                    },
                    configured.CLOUDINARY_API_SECRET,
                ),
            );
            expect(options.body.toString()).not.toContain(configured.CLOUDINARY_API_SECRET);
            expect(options.signal).toBeInstanceOf(AbortSignal);
        },
    );

    it.each([
        ['HTTP error', () => Promise.resolve(new Response('Forbidden', { status: 403 }))],
        ['invalid JSON', () => Promise.resolve(new Response('invalid'))],
        ['unexpected result', () => Promise.resolve(Response.json({ result: 'error' }))],
        ['network failure', () => Promise.reject(new Error('Network unavailable'))],
    ])('converte %s em erro de storage', async (_label, implementation) => {
        vi.stubGlobal('fetch', vi.fn().mockImplementation(implementation));
        await expect(makeStorage(configured).remove('c1')).rejects.toMatchObject({
            code: 'MEDIA_STORAGE_ERROR',
        });
    });

    it('sem configuração não chama Cloudinary', async () => {
        const request = vi.fn();
        vi.stubGlobal('fetch', request);
        await expect(makeStorage({}).remove('c1')).rejects.toMatchObject({
            code: 'MEDIA_NOT_CONFIGURED',
        });
        expect(request).not.toHaveBeenCalled();
    });
});

describe('CloudinaryLogoStorage.signUpload', () => {
    it('inclui o preset na assinatura quando configurado', () => {
        const signed = makeStorage({
            ...configured,
            CLOUDINARY_UPLOAD_PRESET: 'api-kontal',
        }).signUpload('c1');
        expect(signed.uploadPreset).toBe('api-kontal');
        expect(signed.signature).toBe(
            signUploadParams(
                {
                    allowed_formats: signed.allowedFormats,
                    invalidate: true,
                    overwrite: true,
                    public_id: signed.publicId,
                    timestamp: signed.timestamp,
                    upload_preset: 'api-kontal',
                    use_asset_folder_as_public_id_prefix: false,
                },
                configured.CLOUDINARY_API_SECRET,
            ),
        );
    });
    it('devolve os parâmetros assinados do upload da empresa', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(1_700_000_000_000));
        expect(makeStorage(configured).signUpload('c1')).toEqual({
            cloudName: 'demo-cloud',
            apiKey: '123456789012345',
            timestamp: 1700000000,
            publicId: 'kontal/companies/c1/logo',
            allowedFormats: 'png,jpg,jpeg,webp',
            overwrite: true,
            invalidate: true,
            signature: '6710cf80e829c9c3262219baf0fa722f74f5c3ca',
            uploadPreset: 'api-kontal',
            useAssetFolderAsPublicIdPrefix: false,
            uploadUrl: 'https://api.cloudinary.com/v1_1/demo-cloud/image/upload',
        });
    });

    it('sem configuração lança MEDIA_NOT_CONFIGURED', () => {
        expect(() => makeStorage({}).signUpload('c1')).toThrow(
            expect.objectContaining({ code: 'MEDIA_NOT_CONFIGURED' }),
        );
    });

    it.each([
        ['sem preset', { ...configured, CLOUDINARY_UPLOAD_PRESET: undefined }],
        ['sem cloud name', { ...configured, CLOUDINARY_CLOUD_NAME: undefined }],
        ['sem api key', { ...configured, CLOUDINARY_API_KEY: undefined }],
        ['sem api secret', { ...configured, CLOUDINARY_API_SECRET: undefined }],
    ])('configuração %s lança MEDIA_NOT_CONFIGURED', (_label, values) => {
        expect(() => makeStorage(values).signUpload('c1')).toThrow(
            expect.objectContaining({ code: 'MEDIA_NOT_CONFIGURED' }),
        );
    });
});

describe('CloudinaryLogoStorage.isOwnLogoUrl', () => {
    it('valida a URL contra o cloud name configurado e a empresa', () => {
        const storage = makeStorage(configured);
        const url =
            'https://res.cloudinary.com/demo-cloud/image/upload/v1/kontal/companies/c1/logo.png';
        expect(storage.isOwnLogoUrl('c1', url)).toBe(true);
        expect(storage.isOwnLogoUrl('c2', url)).toBe(false);
    });

    it('sem configuração lança MEDIA_NOT_CONFIGURED', () => {
        expect(() => makeStorage({}).isOwnLogoUrl('c1', 'https://x')).toThrow(
            expect.objectContaining({ code: 'MEDIA_NOT_CONFIGURED' }),
        );
    });
});

describe('CloudinaryLogoStorage.upload', () => {
    it('envia bytes ao Cloudinary com assinatura mantida no servidor', async () => {
        const url =
            'https://res.cloudinary.com/demo-cloud/image/upload/v1/kontal/companies/c1/logo.png';
        const request = vi.fn().mockResolvedValue(Response.json({ secure_url: url }));
        vi.stubGlobal('fetch', request);
        await expect(makeStorage(configured).upload('c1', new Uint8Array([1, 2]))).resolves.toBe(
            url,
        );
        const body = request.mock.calls[0][1].body as FormData;
        expect(body.get('upload_preset')).toBe('api-kontal');
        expect(body.get('public_id')).toBe('kontal/companies/c1/logo');
        expect(body.get('signature')).toBeTruthy();
        expect(body.has('api_secret')).toBe(false);
    });
    it('recusa resposta de outra empresa e propaga erro seguro', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(Response.json({ secure_url: 'https://evil.test/logo.png' })),
        );
        await expect(
            makeStorage(configured).upload('c1', new Uint8Array([1])),
        ).rejects.toMatchObject({ code: 'MEDIA_STORAGE_ERROR' });
    });
});
