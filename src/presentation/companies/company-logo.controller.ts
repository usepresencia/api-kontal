import { Body, Controller, Delete, HttpCode, Post, UseGuards } from '@nestjs/common';
import { UploadCompanyLogoService } from '@/application/companies/upload-company-logo.service.js';
import { RemoveCompanyLogoService } from '@/application/companies/remove-company-logo.service.js';
import { WRITE_ROLES } from '@/domain/auth/permissions.js';
import { Roles } from '@/infrastructure/auth/roles.decorator.js';
import { RolesGuard } from '@/infrastructure/auth/roles.guard.js';
import { TenantId } from '@/infrastructure/auth/tenant-id.decorator.js';
import { TenantIsolationGuard } from '@/infrastructure/auth/tenant-isolation.guard.js';
import { toCompanyResponse } from '@/presentation/companies/company.mapper.js';
import { type UploadLogoBody, uploadLogoSchema } from '@/presentation/companies/company.schemas.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

@Controller('company/logo')
@UseGuards(TenantIsolationGuard, RolesGuard)
@Roles(...WRITE_ROLES)
export class CompanyLogoController {
    constructor(
        private readonly uploadLogo: UploadCompanyLogoService,
        private readonly removeLogo: RemoveCompanyLogoService,
    ) {}

    @Post('upload')
    @HttpCode(200)
    async upload(
        @TenantId() companyId: string,
        @Body(new ZodValidationPipe(uploadLogoSchema)) body: UploadLogoBody,
    ) {
        return toCompanyResponse(
            await this.uploadLogo.execute(companyId, Buffer.from(body.data, 'base64')),
        );
    }

    @Delete()
    @HttpCode(204)
    async remove(@TenantId() companyId: string): Promise<void> {
        await this.removeLogo.execute(companyId);
    }
}
