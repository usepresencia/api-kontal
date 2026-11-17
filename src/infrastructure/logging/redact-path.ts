/** Rotas públicas cujo segmento seguinte é um token secreto (link do convite e de pagamento). */
const SECRET_SEGMENT = /\/public\/(invitations|pay)\/[^/?#]+/g;

/** Caminho da requisição sem os tokens dos links públicos, para gravar em log. */
export function redactSecretPath(path: string): string {
    return path.replace(SECRET_SEGMENT, '/public/$1/[token]');
}
