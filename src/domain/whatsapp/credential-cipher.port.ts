export const CREDENTIAL_CIPHER = Symbol('ICredentialCipher');

export interface ICredentialCipher {
    /** Indica se a chave de cifragem está configurada. */
    configured(): boolean;
    /** Cifra o valor, vinculando-o ao contexto informado. */
    encrypt(value: string, context: string): string;
    /** Decifra um valor cifrado com o mesmo contexto. */
    decrypt(value: string, context: string): string;
}
