import { Module } from '@nestjs/common';
import { BankSyncService } from '@/application/banking/bank-sync.service.js';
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
        MovementReconciler,
        BankSyncService,
    ],
    exports: [BankSyncService, MovementReconciler],
})
export class BankingModule {}
