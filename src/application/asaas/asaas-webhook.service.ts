import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
    ASAAS_INTEGRATION_REPOSITORY,
    type IAsaasIntegrationRepository,
} from '@/domain/asaas/asaas-integration.repository.interface.js';
import {
    ASAAS_WEBHOOK_EVENT_REPOSITORY,
    type IAsaasWebhookEventRepository,
} from '@/domain/asaas/asaas-webhook-event.repository.interface.js';
import type { ICompanyRepository } from '@/domain/repositories/company.repository.interface.js';
import { COMPANY_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';
import { secureEqual } from '@/utils/webhook-signature.js';

const eventSchema = z.object({
    id: z.string().min(1).max(100),
    event: z.string().min(1).max(100),
    payment: z.object({ id: z.string().min(1).max(100) }).optional(),
});

const unauthorized = () => new UnauthorizedException('Não autorizado.');

/** Recebe os avisos do Asaas: autentica pelo token da empresa e guarda o evento para processar. */
@Injectable()
export class AsaasWebhookService {
    constructor(
        @Inject(ASAAS_INTEGRATION_REPOSITORY)
        private readonly integrations: IAsaasIntegrationRepository,
        @Inject(ASAAS_WEBHOOK_EVENT_REPOSITORY)
        private readonly events: IAsaasWebhookEventRepository,
        @Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository,
    ) {}

    /**
     * Valida o token e grava o evento uma única vez.
     * @throws UnauthorizedException token ausente, errado ou integração desconhecida/desconectada
     * @throws BadRequestException corpo fora do formato do Asaas (só depois de autenticado)
     */
    async receive(
        integrationId: string,
        token: string | undefined,
        body: unknown,
    ): Promise<'ACCEPTED' | 'IGNORED'> {
        const integration = await this.integrations.findById(integrationId);
        const hash = createHash('sha256')
            .update(token ?? '')
            .digest('hex');
        if (
            !integration ||
            !token ||
            !integration.webhookTokenHash ||
            !secureEqual(hash, integration.webhookTokenHash)
        )
            throw unauthorized();
        const parsed = eventSchema.safeParse(body);
        if (!parsed.success) throw new BadRequestException('Evento inválido.');
        const company = await this.companies.findById(integration.companyId);
        if (!company?.isActive || !parsed.data.payment) return 'IGNORED';
        const saved = await this.events.record(integration.id, {
            eventId: parsed.data.id,
            type: parsed.data.event,
            asaasPaymentId: parsed.data.payment.id,
        });
        return saved ? 'ACCEPTED' : 'IGNORED';
    }
}
