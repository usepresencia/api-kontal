import { Module } from '@nestjs/common';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasDevSimulationService } from '@/application/asaas/asaas-dev-simulation.service.js';
import { AsaasReconcilerService } from '@/application/asaas/asaas-reconciler.service.js';
import { PendingRoleResolver } from '@/application/asaas/pending-role-resolver.service.js';
import { PendingSettlementRetrier } from '@/application/asaas/pending-settlement-retrier.service.js';
import { PendingSettlementsService } from '@/application/asaas/pending-settlements.service.js';
import { SettlementChecker } from '@/application/asaas/settlement-checker.service.js';
import { SettlementParker } from '@/application/asaas/settlement-parker.service.js';
import { AutoSettlementService } from '@/application/asaas/auto-settlement.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { AsaasDevController } from '@/presentation/asaas/asaas-dev.controller.js';
import { PendingSettlementsController } from '@/presentation/asaas/pending-settlements.controller.js';
import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { BankingModule } from '@/presentation/banking/banking.module.js';
import { BillingModule } from '@/presentation/billing/billing.module.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';

/** Baixa automática dos pagamentos do Asaas. */
@Module({
    imports: [AsaasModule, AsaasGatewayModule, LedgerModule, BillingModule, BankingModule],
    controllers: [PendingSettlementsController, AsaasDevController],
    providers: [
        AutoSettlementService,
        SettlementChecker,
        SettlementParker,
        SettlementPendingNotifierService,
        AsaasEventProcessor,
        PendingSettlementsService,
        PendingRoleResolver,
        PendingSettlementRetrier,
        AsaasReconcilerService,
        AsaasDevSimulationService,
    ],
    exports: [
        AsaasEventProcessor,
        AutoSettlementService,
        SettlementPendingNotifierService,
        AsaasReconcilerService,
    ],
})
export class AsaasSettlementModule {}
