import { Inject, Injectable } from '@nestjs/common';
import type { IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { FIREBASE_ACCOUNTS } from '@/infrastructure/persistence/persistence.tokens.js';

/** Define a senha de quem entrou pelo link do convite e ainda não tem uma. */
@Injectable()
export class AccountPasswordService {
    constructor(@Inject(FIREBASE_ACCOUNTS) private readonly accounts: IFirebaseAccounts) {}

    /** @throws DomainError CONFLICT se a conta já tem senha */
    async set(firebaseUid: string, password: string): Promise<void> {
        if (await this.accounts.hasPassword(firebaseUid))
            throw new DomainError(
                ErrorCode.CONFLICT,
                'Esta conta já tem senha. Para trocar, use a recuperação de senha.',
            );
        await this.accounts.setPassword(firebaseUid, password);
    }
}
