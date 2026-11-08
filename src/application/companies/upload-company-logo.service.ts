import { Inject, Injectable } from '@nestjs/common';
import type { ICompanyLogoStorage } from '@/domain/companies/company-logo-storage.port.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { LOGO_STORAGE } from '@/infrastructure/media/media.tokens.js';
import { SaveCompanyLogoService } from './save-company-logo.service.js';

export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
function isLogo(bytes: Buffer): boolean {
    return (
        bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
        (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    );
}
@Injectable()
export class UploadCompanyLogoService {
    constructor(
        @Inject(LOGO_STORAGE) private readonly storage: ICompanyLogoStorage,
        private readonly save: SaveCompanyLogoService,
    ) {}
    async execute(companyId: string, bytes: Buffer) {
        if (!bytes.length || bytes.length > MAX_LOGO_BYTES || !isLogo(bytes))
            throw new DomainError(
                ErrorCode.VALIDATION_ERROR,
                'Use uma imagem PNG, JPG ou WEBP de até 2 MB.',
            );
        const url = await this.storage.upload(companyId, bytes);
        return this.save.execute(companyId, url);
    }
}
