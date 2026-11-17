import { createHash, randomBytes } from 'node:crypto';

/** sha256 do token do link do convite, usado para encontrar o convite. */
export function hashInvitationToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

/** Token secreto do link do convite (32 bytes em base64url) e o hash dele. */
export function newInvitationToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: hashInvitationToken(token) };
}
