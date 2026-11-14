import { Injectable, Logger } from '@nestjs/common';
import type { AsaasMethod } from '@/domain/asaas/asaas-gateway.port.js';
import type { TitleType } from '@/domain/ledger/title-type.js';
import type { Cents } from '@/domain/money.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { AsaasIntegrationService } from './asaas-integration.service.js';
import { ChargeService } from './charge.service.js';

export interface ChargeRequest {
    enabled?: boolean;
    methods?: AsaasMethod[];
}

/** Liga a cobrança aos eventos do título. Nunca interrompe quem o chama: o título vem primeiro. */
@Injectable()
export class ChargeHooksService {
    private readonly logger = new Logger(ChargeHooksService.name);

    constructor(
        private readonly charges: ChargeService,
        private readonly integrations: AsaasIntegrationService,
    ) {}

    /**
     * Cria a cobrança se o título a pediu ou, sem pedido, se a integração gera por padrão.
     * Devolve o motivo, em texto para o usuário, quando a cobrança não pôde ser criada.
     */
    async afterTitleCreated(
        companyId: string,
        titleId: string,
        type: TitleType,
        request: ChargeRequest | undefined,
    ): Promise<string | null> {
        try {
            if (type !== 'INCOME') return null;
            const integration = await this.integrations.find(companyId);
            if (!integration) return null;
            if (!(request?.enabled ?? integration.chargeByDefault)) return null;
            await this.charges.create(
                companyId,
                titleId,
                request?.methods ? { methods: request.methods } : {},
            );
            return null;
        } catch (error) {
            this.logger.warn('Não foi possível criar a cobrança do título.');
            return error instanceof DomainError && error.code === ErrorCode.CHARGE_NOT_POSSIBLE
                ? error.message
                : 'Não foi possível gerar a cobrança agora; gere pelo título.';
        }
    }

    async afterTitleUpdated(companyId: string, titleId: string): Promise<void> {
        await this.safely(() => this.charges.syncTitle(companyId, titleId));
    }

    /** Baixa manual: cancela a cobrança e, se sobrou saldo, emite outra com o mesmo link. */
    async afterManualSettlement(
        companyId: string,
        titleId: string,
        remaining: Cents,
    ): Promise<void> {
        await this.safely(async () => {
            if (!(await this.charges.get(companyId, titleId))) return;
            if (remaining > 0) await this.charges.reissue(companyId, titleId);
            else await this.charges.cancel(companyId, titleId);
        });
    }

    async beforeTitleDeleted(
        companyId: string,
        titleId: string,
    ): Promise<{ asaasPaymentId: string } | null> {
        try {
            return await this.charges.snapshot(companyId, titleId);
        } catch {
            return null;
        }
    }

    async afterTitleDeleted(
        companyId: string,
        snapshot: { asaasPaymentId: string } | null,
    ): Promise<void> {
        if (!snapshot) return;
        await this.safely(() => this.charges.cancelDetached(companyId, snapshot.asaasPaymentId));
    }

    private async safely(work: () => Promise<unknown>): Promise<void> {
        try {
            await work();
        } catch {
            this.logger.warn('Não foi possível atualizar a cobrança do Asaas.');
        }
    }
}
