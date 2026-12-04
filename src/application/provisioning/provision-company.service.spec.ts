import type { ProvisionCompanyServices } from '@/scripts/provision-company.js';
import { ProvisionCompanyService } from './provision-company.service.js';

const COMPANY_ID = '3f6d0a2e-8b1c-4f5e-9a7d-1c2b3a4d5e6f';
vi.mock('@/scripts/apply-plan-template.js', () => ({
    applyPlanTemplate: vi.fn().mockResolvedValue({ planId: 'plan-1', accounts: 130, presets: 11 }),
}));

const services = {
    createCompany: { execute: vi.fn() },
    listCompanies: { execute: vi.fn() },
    listPlans: { execute: vi.fn() },
    createPlan: { execute: vi.fn() },
    createAccount: { execute: vi.fn() },
    createPreset: { execute: vi.fn() },
    grantAccess: { execute: vi.fn() },
};
const service = () => new ProvisionCompanyService(services as unknown as ProvisionCompanyServices);
const input = {
    eventId: 'tenant:abc',
    plan: 'trial' as const,
    name: 'Kontal Empresa',
    cnpj: '58.605.846/0001-35',
    ownerEmail: 'Dono@Exemplo.com',
    ownerName: 'Maria Dona',
};

beforeEach(() => {
    for (const item of Object.values(services)) item.execute.mockReset();
    services.listCompanies.execute.mockResolvedValue({
        items: [],
        page: 1,
        pageSize: 100,
        total: 0,
    });
    services.listPlans.execute.mockResolvedValue({ items: [], page: 1, pageSize: 100, total: 0 });
    services.createCompany.execute.mockResolvedValue({ id: COMPANY_ID });
    services.grantAccess.execute.mockResolvedValue({ alreadyProcessed: false });
});

describe('ProvisionCompanyService', () => {
    it('cria a empresa com dados provisórios, o plano de contas e o acesso de Dono', async () => {
        const result = await service().execute(input);
        expect(result).toEqual({
            companyId: COMPANY_ID,
            companyStatus: 'created',
            ownerGranted: true,
        });
        expect(services.createCompany.execute).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Kontal Empresa',
                socialReason: 'Kontal Empresa',
                cnpj: '58.605.846/0001-35',
                email: 'dono@exemplo.com',
            }),
            'trial',
        );
        expect(services.grantAccess.execute).toHaveBeenCalledWith({
            eventId: 'tenant:abc:owner:dono@exemplo.com',
            email: 'dono@exemplo.com',
            name: 'Maria Dona',
            companyId: COMPANY_ID,
            role: 'OWNER',
        });
    });

    it('repetir o mesmo cadastro reaproveita a empresa e não duplica o acesso', async () => {
        services.listCompanies.execute.mockResolvedValue({
            items: [{ id: COMPANY_ID, cnpj: '58605846000135' }],
            page: 1,
            pageSize: 100,
            total: 1,
        });
        services.listPlans.execute.mockResolvedValue({
            items: [{ name: 'Plano de Contas de Empresa de Tecnologia' }],
            page: 1,
            pageSize: 100,
            total: 1,
        });
        services.grantAccess.execute.mockResolvedValue({ alreadyProcessed: true });
        await expect(service().execute(input)).resolves.toEqual({
            companyId: COMPANY_ID,
            companyStatus: 'existing',
            ownerGranted: false,
        });
        expect(services.createCompany.execute).not.toHaveBeenCalled();
    });
});
