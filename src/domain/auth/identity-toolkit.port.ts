/** Login do Firebase pela API REST (Identity Toolkit), para abrir sessão em nome do usuário. */
export interface IIdentityToolkit {
    /** Indica se a chave web do Firebase está configurada. */
    configured(): boolean;
    /** Troca um custom token por um ID token do usuário. */
    signInWithCustomToken(customToken: string): Promise<{ idToken: string }>;
}
export const IDENTITY_TOOLKIT = Symbol('IIdentityToolkit');
