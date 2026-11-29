import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Emissor local no lugar do auth: publica as chaves em `/jwks` e assina access tokens. */
export async function startTestIssuer() {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }];
    const server = createServer((_request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ keys }));
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    server.unref();
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    return {
        url,
        /** Claims ou cabeçalho com `undefined` são omitidos do token. */
        sign(claims: Record<string, unknown>, header: Record<string, unknown> = {}): string {
            const now = Math.floor(Date.now() / 1000);
            const body = [
                encode({ alg: 'RS256', typ: 'at+jwt', kid: 'test', ...header }),
                encode({
                    iss: url,
                    aud: 'api-kontal',
                    client_id: 'web-kontal',
                    scope: 'api',
                    iat: now,
                    exp: now + 600,
                    ...claims,
                }),
            ].join('.');
            return `${body}.${sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`;
        },
        close: () => new Promise<void>(resolve => void server.close(() => resolve())),
    };
}
