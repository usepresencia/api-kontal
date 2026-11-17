import { CreatePartyService } from '@/application/parties/create-party.service.js';
import { DeletePartyService } from '@/application/parties/delete-party.service.js';
import { GetPartyService } from '@/application/parties/get-party.service.js';
import { UpdatePartyService } from '@/application/parties/update-party.service.js';
import { PartyEntity } from '@/domain/entities/party.entity.js';
import { partyFixture, presetFixture } from '@test/support/ledger-fakes.js';

const input = {
    kind: 'SUPPLIER' as const,
    name: 'Copel',
    socialReason: 'Companhia Paranaense de Energia',
    document: '11.222.333/0001-81',
    email: '',
    phone: '',
    address: null,
    defaultPresetId: 'pr1',
};

function fakeConsent() {
    return { afterCreate: vi.fn(), afterUpdate: vi.fn() } as never;
}

function fakeParties() {
    return {
        create: vi.fn(),
        findById: vi.fn().mockResolvedValue({ party: partyFixture, defaultPresetName: 'Energia' }),
        list: vi.fn(),
        update: vi.fn(),
        documentOwnerKind: vi.fn().mockResolvedValue(null),
        hasTitlesOfType: vi.fn().mockResolvedValue(false),
        isInUse: vi.fn().mockResolvedValue(false),
        delete: vi.fn(),
        presetDefaultKinds: vi.fn().mockResolvedValue([]),
    };
}

function fakePresets() {
    return {
        create: vi.fn(),
        findById: vi.fn().mockResolvedValue({
            preset: presetFixture,
            billingPlanName: 'Plano',
            accountNames: {},
        }),
        list: vi.fn(),
        update: vi.fn(),
        isInUse: vi.fn(),
        delete: vi.fn(),
    };
}

describe('CreatePartyService', () => {
    it('cria a contraparte com o preset padrão do tenant', async () => {
        const parties = fakeParties();
        const service = new CreatePartyService(parties, fakePresets(), fakeConsent());
        const view = await service.execute('c1', input);
        expect(parties.create).toHaveBeenCalledTimes(1);
        expect(parties.create.mock.calls[0][0]).toMatchObject({
            companyId: 'c1',
            document: '11222333000181',
        });
        expect(view.defaultPresetName).toBe('Energia');
    });

    it('recusa documento repetido no tenant nomeando o cadastro que já o tem', async () => {
        const parties = fakeParties();
        parties.documentOwnerKind.mockResolvedValue('CLIENT');
        const service = new CreatePartyService(parties, fakePresets(), fakeConsent());
        await expect(service.execute('c1', input)).rejects.toMatchObject({
            code: 'PARTY_DOCUMENT_TAKEN',
            message: 'Já existe um cliente com este documento',
        });
        expect(parties.create).not.toHaveBeenCalled();
        expect(parties.documentOwnerKind).toHaveBeenCalledWith('c1', '11222333000181');
    });

    it('nome vazio cita o papel do cadastro', async () => {
        const service = new CreatePartyService(fakeParties(), fakePresets(), fakeConsent());
        await expect(service.execute('c1', { ...input, name: ' ' })).rejects.toMatchObject({
            message: 'Nome do fornecedor é obrigatório',
        });
    });

    it('preset padrão de outro tenant lança PRESET_NOT_FOUND', async () => {
        const presets = fakePresets();
        presets.findById.mockResolvedValue(null);
        const service = new CreatePartyService(fakeParties(), presets, fakeConsent());
        await expect(service.execute('c1', input)).rejects.toMatchObject({
            code: 'PRESET_NOT_FOUND',
        });
    });

    it('aceita contraparte sem preset padrão', async () => {
        const service = new CreatePartyService(fakeParties(), fakePresets(), fakeConsent());
        await expect(
            service.execute('c1', { ...input, defaultPresetId: null }),
        ).resolves.toBeDefined();
    });
});

describe('UpdatePartyService', () => {
    it('edita ignorando o próprio documento na checagem de duplicidade', async () => {
        const parties = fakeParties();
        const service = new UpdatePartyService(parties, fakePresets(), fakeConsent());
        await service.execute('c1', 'pt1', { ...input, name: 'Copel Distribuição' });
        expect(parties.documentOwnerKind).toHaveBeenCalledWith('c1', '11222333000181', 'pt1');
        expect(parties.update.mock.calls[0][1]).toMatchObject({ name: 'Copel Distribuição' });
    });

    it('documento de outra contraparte lança PARTY_DOCUMENT_TAKEN', async () => {
        const parties = fakeParties();
        parties.documentOwnerKind.mockResolvedValue('BOTH');
        const service = new UpdatePartyService(parties, fakePresets(), fakeConsent());
        await expect(service.execute('c1', 'pt1', input)).rejects.toMatchObject({
            code: 'PARTY_DOCUMENT_TAKEN',
            message: 'Já existe um cliente ou fornecedor com este documento',
        });
    });

    it('recusa mudar o tipo quando há títulos que ele deixaria de aceitar', async () => {
        const parties = fakeParties();
        parties.hasTitlesOfType.mockImplementation(
            async (_id: string, type: string) => type === 'EXPENSE',
        );
        const service = new UpdatePartyService(parties, fakePresets(), fakeConsent());
        await expect(
            service.execute('c1', 'pt1', { ...input, kind: 'CLIENT' }),
        ).rejects.toMatchObject({
            code: 'PARTY_KIND_MISMATCH',
        });
        expect(parties.update).not.toHaveBeenCalled();
    });

    it('permite mudar o tipo quando os títulos continuam compatíveis', async () => {
        const parties = fakeParties();
        parties.hasTitlesOfType.mockImplementation(
            async (_id: string, type: string) => type === 'EXPENSE',
        );
        const service = new UpdatePartyService(parties, fakePresets(), fakeConsent());
        await expect(
            service.execute('c1', 'pt1', { ...input, kind: 'BOTH' }),
        ).resolves.toBeDefined();
    });

    it('contraparte de outro tenant lança PARTY_NOT_FOUND', async () => {
        const parties = fakeParties();
        parties.findById.mockResolvedValue(null);
        const service = new UpdatePartyService(parties, fakePresets(), fakeConsent());
        await expect(service.execute('c1', 'x', input)).rejects.toMatchObject({
            code: 'PARTY_NOT_FOUND',
        });
    });
});

describe('DeletePartyService', () => {
    it('exclui a contraparte sem títulos', async () => {
        const parties = fakeParties();
        await new DeletePartyService(parties).execute('c1', 'pt1');
        expect(parties.delete).toHaveBeenCalledWith('c1', 'pt1');
    });

    it('contraparte com título lança PARTY_IN_USE com o papel dela e não apaga', async () => {
        const parties = fakeParties();
        parties.findById.mockResolvedValue({
            party: PartyEntity.create({ ...input, id: 'pt1', companyId: 'c1' }),
            defaultPresetName: null,
        });
        parties.isInUse.mockResolvedValue(true);
        await expect(new DeletePartyService(parties).execute('c1', 'pt1')).rejects.toMatchObject({
            code: 'PARTY_IN_USE',
            message: 'Exclusão bloqueada: este fornecedor tem títulos',
        });
        expect(parties.delete).not.toHaveBeenCalled();
    });
});

describe('GetPartyService', () => {
    it('lança PARTY_NOT_FOUND para contraparte de outro tenant', async () => {
        const parties = fakeParties();
        parties.findById.mockResolvedValue(null);
        await expect(new GetPartyService(parties).execute('c1', 'x')).rejects.toMatchObject({
            code: 'PARTY_NOT_FOUND',
            message: 'Cadastro não encontrado',
        });
    });
});

describe('consentimento ao salvar a contraparte', () => {
    it('pede o consentimento depois de criar', async () => {
        const consent = { afterCreate: vi.fn(), afterUpdate: vi.fn() };
        const service = new CreatePartyService(fakeParties(), fakePresets(), consent as never);
        await service.execute('company-1', input);
        expect(consent.afterCreate).toHaveBeenCalledWith('company-1', expect.any(String));
    });
    it('avisa o consentimento do telefone anterior e do novo ao atualizar', async () => {
        const consent = { afterCreate: vi.fn(), afterUpdate: vi.fn() };
        const parties = fakeParties();
        const service = new UpdatePartyService(parties, fakePresets(), consent as never);
        await service.execute('company-1', partyFixture.id, { ...input, phone: '(11) 98888-7777' });
        expect(consent.afterUpdate).toHaveBeenCalledWith(
            'company-1',
            partyFixture.id,
            partyFixture.phone,
            '(11) 98888-7777',
        );
    });
});
