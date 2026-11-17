import { UpdateProfileService } from './update-profile.service.js';

const users = { updateProfile: vi.fn(async () => ({ id: 'u1' })) };
const memberConsents = { onPhoneChanged: vi.fn(async () => undefined) };
const service = new UpdateProfileService(users as never, memberConsents as never);

beforeEach(() => vi.clearAllMocks());

it('trocar o telefone volta o consentimento a desconhecido e pede de novo', async () => {
    await service.execute('u1', { name: 'Ana', phone: '(11) 97777-6666' }, '5511988887777');
    expect(users.updateProfile).toHaveBeenCalledWith('u1', {
        name: 'Ana',
        phone: '(11) 97777-6666',
    });
    expect(memberConsents.onPhoneChanged).toHaveBeenCalledWith('u1');
});

it('o mesmo telefone em outro formato não pede de novo', async () => {
    await service.execute('u1', { name: 'Ana', phone: '(11) 98888-7777' }, '5511988887777');
    expect(memberConsents.onPhoneChanged).not.toHaveBeenCalled();
});

it('apagar o telefone não pede consentimento', async () => {
    await service.execute('u1', { name: 'Ana', phone: null }, '5511988887777');
    expect(memberConsents.onPhoneChanged).not.toHaveBeenCalled();
});
