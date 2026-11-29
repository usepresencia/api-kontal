import type { SaveCompanyLogoService } from './save-company-logo.service.js';
import { UploadCompanyLogoService, MAX_LOGO_BYTES } from './upload-company-logo.service.js';
const storage = { upload: vi.fn(), remove: vi.fn(), isOwnLogoUrl: vi.fn() };
const save = { execute: vi.fn() };
const service = new UploadCompanyLogoService(storage, save as unknown as SaveCompanyLogoService);
beforeEach(() => {
    vi.resetAllMocks();
    storage.upload.mockResolvedValue('https://example.test/logo.png');
    save.execute.mockResolvedValue({ id: 'c1' });
});
it.each([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    Buffer.from('ffd8ff00', 'hex'),
    Buffer.from('RIFF1234WEBP'),
])('permite assinaturas dos formatos suportados', async bytes => {
    await service.execute('c1', bytes);
    expect(storage.upload).toHaveBeenCalledWith('c1', bytes);
    expect(save.execute).toHaveBeenCalledWith('c1', 'https://example.test/logo.png');
});
it('aceita exatamente 2 MB, rejeita um byte a mais e não confia em nome/MIME', async () => {
    const bytes = Buffer.alloc(MAX_LOGO_BYTES);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(bytes);
    await service.execute('c1', bytes);
    storage.upload.mockClear();
    for (const invalid of [
        Buffer.concat([bytes, Buffer.from([0])]),
        Buffer.from('<svg></svg>'),
        Buffer.alloc(0),
    ])
        await expect(service.execute('c1', invalid)).rejects.toMatchObject({
            code: 'VALIDATION_ERROR',
        });
    expect(storage.upload).not.toHaveBeenCalled();
});
it('não persiste URL se upload falhar', async () => {
    storage.upload.mockRejectedValue(new Error('offline'));
    await expect(service.execute('c1', Buffer.from('ffd8ff', 'hex'))).rejects.toThrow('offline');
    expect(save.execute).not.toHaveBeenCalled();
});
