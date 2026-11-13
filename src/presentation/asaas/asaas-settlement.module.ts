import { Module } from '@nestjs/common';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AsaasReconcilerService } from '@/application/asaas/asaas-reconciler.service.js';
import { PendingSettlementsService } from '@/application/asaas/pending-settlements.service.js';
import { AutoSettlementService } from '@/application/asaas/auto-settlement.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { PendingSettlementsController } from '@/presentation/asaas/pending-settlements.controller.js';
import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { BillingModule } from '@/presentation/billing/billing.module.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';

/** Baixa automática dos pagamentos do Asaas; separado do AsaasModule porque depende do ledger. */
@Module({
    imports: [AsaasModule, AsaasGatewayModule, LedgerModule, BillingModule],
    controllers: [PendingSettlementsController],
    providers: [
        AutoSettlementService,
        SettlementPendingNotifierService,
        AsaasEventProcessor,
        PendingSettlementsService,
        AsaasReconcilerService,
    ],
    exports: [
        AsaasEventProcessor,
        AutoSettlementService,
        SettlementPendingNotifierService,
        AsaasReconcilerService,
    ],
})
export class AsaasSettlementModule {}
