/** Endereço de uma página do app, mantendo o caminho do próprio endereço (ex.: `https://x/app`). */
export function appUrl(webUrl: string, path: string): string {
    return `${webUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
