import type { CompanyData } from '@/domain/entities/company-profile.entity.js';

export interface ProvisionalCompanyInput {
    name: string;
    cnpj: string;
    ownerEmail: string;
    phone?: string;
}

/**
 * Dados da empresa quando ela nasce no cadastro do console, que só informa o nome, o CNPJ e o dono.
 * O restante entra com valores provisórios, para o dono completar em Meu perfil > Empresa.
 */
export function provisionalCompany(input: ProvisionalCompanyInput, today: Date): CompanyData {
    return {
        name: input.name,
        socialReason: input.name,
        cnpj: input.cnpj,
        openingDate: today,
        cnae: '0000000',
        taxRegime: 'A informar',
        email: input.ownerEmail,
        phone: input.phone ?? '(00) 00000-0000',
        address: {
            zipCode: '00000-000',
            street: 'A informar',
            number: 'S/N',
            complement: null,
            neighborhood: 'A informar',
            city: 'A informar',
            state: 'SP',
        },
    };
}
