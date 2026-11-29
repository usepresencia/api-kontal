import { AccessTokenGuard } from '@/infrastructure/auth/access-token.guard.js';
import { fakeReflector, makeContext } from '@test/support/execution-context.js';

describe('AccessTokenGuard', () => {
    it('libera rotas @Public() sem acionar o Passport', () => {
        const guard = new AccessTokenGuard(fakeReflector({ isPublic: true }));
        expect(guard.canActivate(makeContext().ctx)).toBe(true);
    });
});
