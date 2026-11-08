import { RemoveCompanyLogoService } from '@/application/companies/remove-company-logo.service.js';
import { CompanyProfileEntity } from '@/domain/entities/company-profile.entity.js';
import type { ICompanyProfileRepository } from '@/domain/repositories/company-profile.repository.interface.js';
import { companyDataFixture } from '@test/support/company-data.js';

const companies = {
    create: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
    list: vi.fn(),
} satisfies ICompanyProfileRepository;
const storage = { upload: vi.fn(), isOwnLogoUrl: vi.fn(), remove: vi.fn() };
const service = new RemoveCompanyLogoService(companies, storage);

beforeEach(() => {
    companies.findById.mockReset();
    companies.update.mockReset().mockResolvedValue(undefined);
    storage.remove.mockReset().mockResolvedValue(undefined);
});

describe('RemoveCompanyLogoService', () => {
    it('limpa o logo e persiste', async () => {
        companies.findById.mockResolvedValue(
            CompanyProfileEntity.create({ id: 'c1', ...companyDataFixture }).withLogo(
                'https://x/l.png',
            ),
        );
        await service.execute('c1');
        expect(storage.remove).toHaveBeenCalledWith('c1');
        expect(companies.update).toHaveBeenCalledWith(expect.objectContaining({ logoUrl: null }));
    });

    it('preserva a URL no banco se a exclusão no storage falhar', async () => {
        companies.findById.mockResolvedValue(
            CompanyProfileEntity.create({ id: 'c1', ...companyDataFixture }).withLogo(
                'https://x/l.png',
            ),
        );
        storage.remove.mockRejectedValue(new Error('Storage unavailable'));
        await expect(service.execute('c1')).rejects.toThrow('Storage unavailable');
        expect(companies.update).not.toHaveBeenCalled();
    });

    it('sem logo não acessa o storage nem grava novamente', async () => {
        companies.findById.mockResolvedValue(
            CompanyProfileEntity.create({ id: 'c1', ...companyDataFixture }),
        );
        await service.execute('c1');
        expect(storage.remove).not.toHaveBeenCalled();
        expect(companies.update).not.toHaveBeenCalled();
    });

    it('empresa inexistente lança COMPANY_NOT_FOUND', async () => {
        companies.findById.mockResolvedValue(null);
        await expect(service.execute('x')).rejects.toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    });
});
