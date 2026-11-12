import { Inject, Injectable } from '@nestjs/common';
import type { IFirebaseAccounts } from '@/domain/auth/firebase-accounts.port.js';
import { revokeMembership } from '@/domain/auth/kontal-memberships-claim.js';
import type { IProvisioningRepository } from '@/domain/repositories/provisioning.repository.interface.js';
import {
    FIREBASE_ACCOUNTS,
    PROVISIONING_REPOSITORY,
} from '@/infrastructure/persistence/persistence.tokens.js';
import { runRecorded, wasProcessed } from './provisioning-event.js';

export interface RevokeKontalAccessInput {
    /** Chave de idempotência: o mesmo evento não é processado duas vezes. */
    eventId: string;
    email: string;
    companyId: string;
}

@Injectable()
export class RevokeKontalAccessService {
    constructor(
        @Inject(FIREBASE_ACCOUNTS) private readonly accounts: IFirebaseAccounts,
        @Inject(PROVISIONING_REPOSITORY) private readonly provisioning: IProvisioningRepository,
    ) {}

    /**
     * Tira a empresa da claim `kontalMemberships` do usuário. Conta ou acesso inexistente não é
     * erro. O vínculo no banco é desativado no próximo login do usuário.
     * @returns `alreadyProcessed: true` quando o evento já tinha sido concluído
     */
    async execute(input: RevokeKontalAccessInput): Promise<{ alreadyProcessed: boolean }> {
        const email = input.email.trim().toLowerCase();
        if (await wasProcessed(this.provisioning, input.eventId)) return { alreadyProcessed: true };

        const record = {
            id: input.eventId,
            action: 'REVOKE' as const,
            email,
            companyId: input.companyId,
            role: null,
        };
        await runRecorded(this.provisioning, record, async () => {
            const account = await this.accounts.findByEmail(email);
            if (!account) return;
            const memberships = revokeMembership(account.memberships, input.companyId);
            if (memberships.length !== account.memberships.length) {
                await this.accounts.setMemberships(account.uid, memberships);
            }
        });
        return { alreadyProcessed: false };
    }
}
