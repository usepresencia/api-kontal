import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/env.schema.js';
import type { ICompanyLogoStorage } from '@/domain/companies/company-logo-storage.port.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { signUploadParams } from '@/infrastructure/media/cloudinary-signature.js';
import { isCompanyLogoUrl, logoPublicId } from '@/infrastructure/media/logo-url.policy.js';

const ALLOWED_FORMATS = 'png,jpg,jpeg,webp';

@Injectable()
export class CloudinaryLogoStorage implements ICompanyLogoStorage {
    constructor(private readonly config: ConfigService<Env, true>) {}

    signUpload(companyId: string) {
        const { cloudName, apiKey, apiSecret } = this.credentials();
        const timestamp = Math.floor(Date.now() / 1000);
        const publicId = logoPublicId(companyId);
        const uploadPreset = this.config.get('CLOUDINARY_UPLOAD_PRESET', { infer: true });
        if (!uploadPreset)
            throw new DomainError(
                ErrorCode.MEDIA_NOT_CONFIGURED,
                'Preset de imagens não configurado.',
            );
        const signature = signUploadParams(
            {
                allowed_formats: ALLOWED_FORMATS,
                invalidate: true,
                overwrite: true,
                public_id: publicId,
                timestamp,
                upload_preset: uploadPreset,
                use_asset_folder_as_public_id_prefix: false,
            },
            apiSecret,
        );
        return {
            cloudName,
            apiKey,
            timestamp,
            publicId,
            allowedFormats: ALLOWED_FORMATS,
            overwrite: true,
            invalidate: true,
            signature,
            uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
            uploadPreset,
            useAssetFolderAsPublicIdPrefix: false,
        };
    }

    async upload(companyId: string, bytes: Uint8Array): Promise<string> {
        const signed = this.signUpload(companyId);
        const body = new FormData();
        body.append('file', new Blob([new Uint8Array(bytes)]), 'logo');
        for (const [key, value] of Object.entries({
            api_key: signed.apiKey,
            timestamp: signed.timestamp,
            public_id: signed.publicId,
            allowed_formats: signed.allowedFormats,
            overwrite: signed.overwrite,
            invalidate: signed.invalidate,
            signature: signed.signature,
            upload_preset: signed.uploadPreset,
            use_asset_folder_as_public_id_prefix: false,
        }))
            body.append(key, String(value));
        try {
            const response = await fetch(signed.uploadUrl, {
                method: 'POST',
                body,
                signal: AbortSignal.timeout(30_000),
            });
            if (!response.ok) throw new Error('Cloudinary upload failed');
            const result = (await response.json()) as { secure_url?: string };
            if (!result.secure_url || !this.isOwnLogoUrl(companyId, result.secure_url))
                throw new Error('Unexpected logo URL');
            return result.secure_url;
        } catch {
            throw new DomainError(
                ErrorCode.MEDIA_STORAGE_ERROR,
                'Não foi possível enviar o logo. Tente novamente.',
            );
        }
    }

    isOwnLogoUrl(companyId: string, url: string): boolean {
        return isCompanyLogoUrl(url, this.credentials().cloudName, companyId);
    }

    async remove(companyId: string): Promise<void> {
        const { cloudName, apiKey, apiSecret } = this.credentials();
        const params = {
            public_id: logoPublicId(companyId),
            timestamp: Math.floor(Date.now() / 1000),
            invalidate: true,
        };
        const body = new URLSearchParams({
            public_id: params.public_id,
            timestamp: String(params.timestamp),
            invalidate: String(params.invalidate),
            api_key: apiKey,
            signature: signUploadParams(params, apiSecret),
        });
        try {
            const response = await fetch(
                `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
                { method: 'POST', body, signal: AbortSignal.timeout(10_000) },
            );
            if (!response.ok) throw new Error('Cloudinary delete failed');
            const result = (await response.json()) as { result?: string };
            if (result.result !== 'ok' && result.result !== 'not found') {
                throw new Error('Unexpected Cloudinary result');
            }
        } catch {
            throw new DomainError(
                ErrorCode.MEDIA_STORAGE_ERROR,
                'Não foi possível remover o logo. Tente novamente.',
            );
        }
    }

    private credentials(): { cloudName: string; apiKey: string; apiSecret: string } {
        const cloudName = this.config.get('CLOUDINARY_CLOUD_NAME', { infer: true });
        const apiKey = this.config.get('CLOUDINARY_API_KEY', { infer: true });
        const apiSecret = this.config.get('CLOUDINARY_API_SECRET', { infer: true });
        if (!cloudName || !apiKey || !apiSecret) {
            throw new DomainError(
                ErrorCode.MEDIA_NOT_CONFIGURED,
                'Armazenamento de imagens não configurado',
            );
        }
        return { cloudName, apiKey, apiSecret };
    }
}
