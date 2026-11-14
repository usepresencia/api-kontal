import { CompanyProfileEntity } from '@/domain/entities/company-profile.entity.js';
import { provisionalCompany } from './provisional-company.js';

const today = new Date('2026-11-14T00:00:00.000Z');
const base = { name: 'Kontal Empresa', cnpj: '58.605.846/0001-35', ownerEmail: 'dono@exemplo.com' };

describe('provisionalCompany', () => {
    it('usa o nome do negócio como razão social e o e-mail do dono como contato', () => {
        const data = provisionalCompany(base, today);
        expect(data).toMatchObject({
            name: 'Kontal Empresa',
            socialReason: 'Kontal Empresa',
            cnpj: '58.605.846/0001-35',
            email: 'dono@exemplo.com',
            openingDate: today,
        });
    });

    it('usa o telefone informado e, sem ele, um provisório para o dono completar', () => {
        expect(provisionalCompany({ ...base, phone: '(45) 99151-9765' }, today).phone).toBe(
            '(45) 99151-9765',
        );
        expect(provisionalCompany(base, today).phone.length).toBeGreaterThan(0);
    });

    it('preenche os dados que o console não pede com valores provisórios que passam na validação', () => {
        const data = provisionalCompany(base, today);
        expect(() => CompanyProfileEntity.create({ id: 'c1', ...data })).not.toThrow();
        expect(data.taxRegime).toBe('A informar');
        expect(data.address.state).toHaveLength(2);
    });

    it('CNPJ inválido é recusado pela validação da empresa', () => {
        const data = provisionalCompany({ ...base, cnpj: '11.111.111/1111-11' }, today);
        expect(() => CompanyProfileEntity.create({ id: 'c1', ...data })).toThrow();
    });
});
