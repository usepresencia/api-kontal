import { Module } from '@nestjs/common';
import { AsaasEventProcessor } from '@/application/asaas/asaas-event.processor.js';
import { AutoSettlementService } from '@/application/asaas/auto-settlement.service.js';
import { SettlementPendingNotifierService } from '@/application/asaas/settlement-pending-notifier.service.js';
import { AsaasGatewayModule } from '@/infrastructure/asaas/asaas-gateway.module.js';
import { AsaasModule } from '@/presentation/asaas/asaas.module.js';
import { LedgerModule } from '@/presentation/ledger/ledger.module.js';

/** Baixa automática dos pagamentos do Asaas; separado do AsaasModule porque depende do ledger. */
@Module({
    imports: [AsaasModule, AsaasGatewayModule, LedgerModule],
    providers: [AutoSettlementService, SettlementPendingNotifierService, AsaasEventProcessor],
    exports: [AsaasEventProcessor, AutoSettlementService, SettlementPendingNotifierService],
})
export class AsaasSettlementModule {}
