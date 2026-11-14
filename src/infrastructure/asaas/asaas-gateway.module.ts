import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import { ASAAS_GATEWAY } from '@/domain/asaas/asaas-gateway.port.js';
import { AsaasHttpGateway } from './asaas-http.gateway.js';
import { AsaasSimulatedGateway } from './asaas-simulated.gateway.js';

@Module({
    providers: [
        AsaasSimulatedGateway,
        {
            provide: ASAAS_GATEWAY,
            inject: [ConfigService, AsaasSimulatedGateway],
            useFactory: (config: ConfigService<Env, true>, simulated: AsaasSimulatedGateway) =>
                config.get('ASAAS_SIMULATED', { infer: true }) ? simulated : new AsaasHttpGateway(),
        },
    ],
    exports: [ASAAS_GATEWAY, AsaasSimulatedGateway],
})
export class AsaasGatewayModule {}
