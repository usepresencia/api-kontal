import { Injectable } from '@nestjs/common';
import type { AsaasMethod } from '@/domain/asaas/asaas-gateway.port.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';

export interface ChargeOptions {
    enabled: boolean;
    methods: AsaasMethod[];
    chargeByDefault: boolean;
}

/** O que o formulário de título precisa saber da integração, sem expor a conta nem a chave. */
@Injectable()
export class ChargeOptionsService {
    constructor(private readonly integrations: AsaasIntegrationService) {}

    async get(companyId: string): Promise<ChargeOptions> {
        const integration = await this.integrations.find(companyId);
        return integration
            ? {
                  enabled: true,
                  methods: integration.methods,
                  chargeByDefault: integration.chargeByDefault,
              }
            : { enabled: false, methods: [], chargeByDefault: false };
    }
}
