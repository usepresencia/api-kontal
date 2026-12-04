import { CreateCompanyService } from '@/application/companies/create-company.service.js';
import type { ICompanyProfileRepository } from '@/domain/repositories/company-profile.repository.interface.js';
import { companyDataFixture } from '@test/support/company-data.js';

const companies = {
    create: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
    list: vi.fn(),
} satisfies ICompanyProfileRepository;
const workspaces = { register: vi.fn() };
const service = new CreateCompanyService(companies, workspaces);

beforeEach(() => {
    companies.create.mockReset().mockResolvedValue(undefined);
    workspaces.register.mockReset().mockResolvedValue(undefined);
});

describe('CreateCompanyService', () => {
    it('cria a empresa normalizada com um id novo e a persiste', async () => {
        const profile = await service.execute(companyDataFixture, 'trial');
        expect(profile.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(profile.cnpj).toBe('11222333000181');
        expect(profile.address.zipCode).toBe('01310100');
        expect(companies.create).toHaveBeenCalledWith(profile);
    });

    it('registra o workspace com o id e o nome da empresa, antes de persisti-la', async () => {
        const order: string[] = [];
        workspaces.register.mockImplementation(async () => void order.push('workspace'));
        companies.create.mockImplementation(async () => void order.push('empresa'));
        const profile = await service.execute(companyDataFixture, 'trial');
        expect(workspaces.register).toHaveBeenCalledWith({
            id: profile.id,
            name: companyDataFixture.name,
            plan: 'trial',
        });
        expect(order).toEqual(['workspace', 'empresa']);
    });

    it('registra o workspace no plano informado', async () => {
        await service.execute(companyDataFixture, 'business');
        expect(workspaces.register).toHaveBeenCalledWith(
            expect.objectContaining({ plan: 'business' }),
        );
    });

    it('não persiste a empresa quando o workspace não é registrado', async () => {
        const failure = new Error('firestore');
        workspaces.register.mockRejectedValue(failure);
        await expect(service.execute(companyDataFixture, 'trial')).rejects.toBe(failure);
        expect(companies.create).not.toHaveBeenCalled();
    });

    it('dados inválidos não chegam ao repositório', async () => {
        await expect(
            service.execute({ ...companyDataFixture, cnpj: '123' }, 'trial'),
        ).rejects.toMatchObject({
            code: 'VALIDATION_ERROR',
        });
        expect(companies.create).not.toHaveBeenCalled();
        expect(workspaces.register).not.toHaveBeenCalled();
    });

    it('propaga o erro de CNPJ duplicado do repositório', async () => {
        const conflict = Object.assign(new Error('dup'), { code: 'CNPJ_ALREADY_REGISTERED' });
        companies.create.mockRejectedValue(conflict);
        await expect(service.execute(companyDataFixture, 'trial')).rejects.toBe(conflict);
    });
});
