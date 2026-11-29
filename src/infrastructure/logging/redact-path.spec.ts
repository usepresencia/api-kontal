import { redactSecretPath } from './redact-path.js';

it('esconde o token dos links públicos de convite e de pagamento', () => {
    expect(redactSecretPath('/api/v1/public/invitations/tok-secreto/session')).toBe(
        '/api/v1/public/invitations/[token]/session',
    );
    expect(redactSecretPath('/api/v1/public/pay/abc123?x=1')).toBe(
        '/api/v1/public/pay/[token]?x=1',
    );
    expect(redactSecretPath('/api/v1/company/users')).toBe('/api/v1/company/users');
});
