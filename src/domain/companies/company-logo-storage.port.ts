export interface ICompanyLogoStorage {
    remove(companyId: string): Promise<void>;
    /**
     * Envia os bytes validados do logo para o armazenamento.
     * @throws DomainError MEDIA_NOT_CONFIGURED se o Cloudinary não estiver configurado
     */
    upload(companyId: string, bytes: Uint8Array): Promise<string>;
    /**
     * Indica se a URL é o logo desta empresa no nosso Cloudinary.
     * @throws DomainError MEDIA_NOT_CONFIGURED se o Cloudinary não estiver configurado
     */
    isOwnLogoUrl(companyId: string, url: string): boolean;
}
