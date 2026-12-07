import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    ChargeHooksService,
    type ChargeRequest,
} from '@/application/asaas/charge-hooks.service.js';
import { MovementNotifierService } from '@/application/reminders/movement-notifier.service.js';
import { randomUUID } from 'node:crypto';
import { resolveDestination } from '@/application/ledger/destination-account.js';
import { resolvePartyPreset } from '@/application/ledger/resolve-party-preset.js';
import { creationJournal } from '@/application/ledger/journal-builder.js';
import type { IClock } from '@/domain/clock.js';
import type { PresetEntity } from '@/domain/entities/preset.entity.js';
import { TitleEntity } from '@/domain/entities/title.entity.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { resolveTitleAccounts } from '@/domain/ledger/posting.policy.js';
import { resolveOpening } from '@/domain/ledger/title-opening.js';
import type { TitleType } from '@/domain/ledger/title-type.js';
import type { Cents } from '@/domain/money.js';
import type { ILedgerUnitOfWork } from '@/domain/repositories/ledger.unit-of-work.interface.js';
import type { TitleView } from '@/domain/repositories/title-read.repository.interface.js';
import { LEDGER_UNIT_OF_WORK } from '@/infrastructure/persistence/persistence.tokens.js';
import { CLOCK } from '@/infrastructure/time/time.tokens.js';

interface CreateTitleInput {
    partyId: string;
    /** Preset do título; sem ele vale o preset padrão da contraparte. */
    presetId?: string;
    type: TitleType;
    description: string;
    amount: Cents;
    issueDate?: Date;
    expirationDate: Date;
    feesPercentageMonthly?: number;
    destinationAccountId?: string;
    isOpening?: boolean;
    openingDate?: Date;
    settledAmount?: Cents;
    /** Pedido de cobrança no Asaas; sem ele vale o padrão da integração. */
    charge?: ChargeRequest;
    /** Quando falso, o cliente não recebe o aviso de título criado; padrão verdadeiro. */
    notifyParty?: boolean;
}

@Injectable()
export class CreateTitleService {
    constructor(
        @Inject(LEDGER_UNIT_OF_WORK) private readonly uow: ILedgerUnitOfWork,
        @Inject(CLOCK) private readonly clock: IClock,
        @Optional() private readonly movements?: MovementNotifierService,
        @Optional() private readonly charges?: ChargeHooksService,
    ) {}

    /**
     * Cria o título com as contas do preset e grava o lançamento de criação na mesma transação.
     * @throws DomainError PARTY_NOT_FOUND, PARTY_INACTIVE, PARTY_KIND_MISMATCH,
     *   PARTY_PRESET_REQUIRED, PRESET_NOT_FOUND, PRESET_INACTIVE, TITLE_NOT_POSTABLE,
     *   DESTINATION_ACCOUNT_INVALID, OPENING_TITLE_INVALID
     */
    async execute(
        companyId: string,
        input: CreateTitleInput,
    ): Promise<TitleView & { chargeWarning?: string }> {
        const view = await this.uow.run(async tx => {
            const { party, preset } = await resolvePartyPreset(tx, companyId, input);
            const today = this.clock.today();
            const opening = resolveOpening(input, {
                amount: input.amount,
                issueDate: input.issueDate,
                today,
            });
            const resultOverride = opening
                ? this.openingAccount(preset, input.destinationAccountId)
                : await resolveDestination(
                      tx,
                      companyId,
                      preset,
                      input.type,
                      input.destinationAccountId,
                  );
            const title = TitleEntity.create({
                id: randomUUID(),
                companyId,
                presetId: preset.id,
                partyId: party.id,
                accounts: resolveTitleAccounts(input.type, preset.accounts, resultOverride),
                type: input.type,
                description: input.description,
                amount: input.amount,
                today,
                issueDate: input.issueDate,
                expirationDate: input.expirationDate,
                feesPercentageMonthly: input.feesPercentageMonthly,
                opening: opening ?? undefined,
            });
            await tx.titles.insertAll([title]);
            await tx.journal.writeAll([creationJournal(title)]);
            return { title, presetName: preset.name, partyName: party.name };
        });
        let chargeWarning: string | null = null;
        if (!input.isOpening) {
            chargeWarning =
                (await this.charges?.afterTitleCreated(
                    companyId,
                    view.title.id,
                    input.type,
                    input.charge,
                )) ?? null;
            if (input.notifyParty !== false)
                await this.movements?.titleCreated(companyId, view.title.id);
        }
        return chargeWarning ? { ...view, chargeWarning } : view;
    }

    private openingAccount(preset: PresetEntity, destinationAccountId: string | undefined): string {
        if (destinationAccountId !== undefined) {
            throw new DomainError(
                ErrorCode.DESTINATION_ACCOUNT_INVALID,
                'Título de implantação não aceita conta de destino',
            );
        }
        const account = preset.accounts.openingBalance;
        if (!account) {
            throw new DomainError(
                ErrorCode.TITLE_NOT_POSTABLE,
                'O preset precisa da conta de saldos iniciais (openingBalance) para títulos de implantação',
            );
        }
        return account;
    }
}
