import { Controller, Get, UseGuards } from '@nestjs/common';
import { ChargeOptionsService } from '@/application/asaas/charge-options.service.js';
import { WRITE_ROLES } from '@/domain/auth/permissions.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';

/** Opções de cobrança para quem cria títulos (quem escreve no financeiro, não só o dono). */
@Controller('company/charge-options')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles(...WRITE_ROLES)
export class ChargeOptionsController {
    constructor(private readonly options: ChargeOptionsService) {}

    @Get() get(@TenantId() companyId: string) {
        return this.options.get(companyId);
    }
}
