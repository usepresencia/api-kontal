import { Module } from '@nestjs/common';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
import { BankTitleCreator } from '@/application/banking/bank-title-creator.service.js';
import { MovementPendingNotifier } from '@/application/banking/movement-pending-notifier.service.js';
import { MovementSuggester } from '@/application/banking/movement-suggester.service.js';
import { MovementReconciler } from '@/application/banking/movement-reconciler.service.js';
import { BANK_FEEDS } from '@/domain/banking/bank-feed.port.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { AsaasBankFeed } from '@/infrastructure/banking/asaas-bank-feed.js';
import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';

/** Conciliação bancária: o motor único e os adaptadores de cada banco. */
@Module({
    imports: [AsaasModule, AsaasGatewayModule, LedgerModule],
    providers: [
        AsaasBankFeed,
        {
            provide: BANK_FEEDS,
            inject: [AsaasBankFeed],
            useFactory: (asaas: AsaasBankFeed) => [asaas],
        },
        MovementSuggester,
        MovementPendingNotifier,
        BankTitleCreator,
        MovementReconciler,
        BankSyncService,
    ],
    exports: [BankSyncService, MovementReconciler, MovementPendingNotifier],
})
export class BankingModule {}
