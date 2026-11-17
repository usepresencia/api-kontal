import { hashInvitationToken, newInvitationToken } from './invitation-token.js';

it('gera um token secreto em base64url e o hash que o encontra', () => {
    const { token, hash } = newInvitationToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(hashInvitationToken(token));
    expect(hash).not.toBe(token);
    expect(newInvitationToken().token).not.toBe(token);
});
