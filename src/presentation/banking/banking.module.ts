import { Module } from '@nestjs/common';
import { BankMovementRegistrar } from '@/application/banking/bank-movement-registrar.service.js';
import { MovementDecisionReserver } from '@/application/banking/movement-decision-reserver.service.js';
import { BankMovementsService } from '@/application/banking/bank-movements.service.js';
import { BankFeeBacklog } from '@/application/banking/bank-fee-backlog.service.js';
import { BankTransferJournaler } from '@/application/banking/bank-transfer-journaler.service.js';
import { TransferMatcher } from '@/application/banking/transfer-matcher.service.js';
import { BankFeeJournaler } from '@/application/banking/bank-fee-journaler.service.js';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import { BankTitleCreator } from '@/application/banking/bank-title-creator.service.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import { MovementSuggester } from '@/application/banking/movement-suggester.service.js';
import { MovementParker } from '@/application/banking/movement-parker.service.js';
import { TransferRouter } from '@/application/banking/transfer-router.service.js';
import { MovementReconciler } from '@/application/banking/movement-reconciler.service.js';
import { BANK_CONNECTION_REPOSITORY } from '@/domain/banking/bank-connection.repository.interface.js';
import { BANK_FEEDS } from '@/domain/banking/bank-feed.port.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { AsaasBankConnections } from '@/infrastructure/banking/asaas-bank-connections.js';
import { AsaasBankFeed } from '@/infrastructure/banking/asaas-bank-feed.js';
import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { BankConnectionHooksModule } from '@/presentation/banking/bank-connection-hooks.module.js';
import { BankMovementsController } from '@/presentation/banking/bank-movements.controller.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';

/** Conciliação bancária: o motor único e os adaptadores de cada banco. */
@Module({
    imports: [AsaasModule, AsaasGatewayModule, BankConnectionHooksModule, LedgerModule],
    controllers: [BankMovementsController],
    providers: [
        AsaasBankFeed,
        { provide: BANK_CONNECTION_REPOSITORY, useClass: AsaasBankConnections },
        {
            provide: BANK_FEEDS,
            inject: [AsaasBankFeed],
            useFactory: (asaas: AsaasBankFeed) => [asaas],
        },
        MovementSuggester,
        MovementPendingNotifier,
        BankTitleCreator,
        BankFeeJournaler,
        BankTransferJournaler,
        TransferMatcher,
        BankFeeBacklog,
        MovementParker,
        TransferRouter,
        MovementReconciler,
        BankSyncService,
        MovementDecisionReserver,
        BankMovementsService,
        BankMovementRegistrar,
    ],
    exports: [BankSyncService, MovementReconciler, MovementPendingNotifier, BankFeeBacklog],
})
export class BankingModule {}
