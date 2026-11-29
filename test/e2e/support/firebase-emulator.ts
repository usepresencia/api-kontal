import { firebaseAuth } from '@/infrastructure/auth/firebase.config.js';
import { withoutUndefined } from '@/utils/without-undefined.js';
import { testIssuer } from './test-issuer.js';

interface Identity {
    uid: string;
    email?: string;
    name?: string;
    claims?: Record<string, unknown>;
}

export const identities = {
    admin: {
        uid: 'uid-admin',
        email: 'admin@kontal.test',
        name: 'Admin',
        claims: { platformRole: 'INTERNAL_ADMIN' },
    },
    billing: {
        uid: 'uid-billing',
        email: 'billing@kontal.test',
        claims: { platformRole: 'INTERNAL_BILLING' },
    },
    support: {
        uid: 'uid-support',
        email: 'support@kontal.test',
        claims: { platformRole: 'INTERNAL_SUPPORT' },
    },
    customer: { uid: 'uid-customer', email: 'cliente@presencia.test' },
    member: { uid: 'uid-member', email: 'membro@presencia.test', name: 'Membro' },
    noemail: { uid: 'uid-noemail' },
} satisfies Record<string, Identity>;

export type IdentityKey = keyof typeof identities;

const AUTH_URL = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const FIRESTORE_URL = `http://${process.env.FIRESTORE_EMULATOR_HOST}`;
const PASSWORD = 'senha-123456';
const tokens = new Map<IdentityKey, string>();

/** Apaga contas e documentos dos emulators e esquece os tokens emitidos. */
export async function clearEmulators(): Promise<void> {
    const project = process.env.FIREBASE_PROJECT_ID;
    await Promise.all([
        fetch(`${AUTH_URL}/emulator/v1/projects/${project}/accounts`, { method: 'DELETE' }),
        fetch(`${FIRESTORE_URL}/emulator/v1/projects/${project}/databases/(default)/documents`, {
            method: 'DELETE',
        }),
    ]);
    tokens.clear();
}

/** Cria o usuário no Auth Emulator (com claims) e devolve um access token válido para ele. */
export async function emulatorToken(key: IdentityKey): Promise<string> {
    const cached = tokens.get(key);
    if (cached) return cached;

    const identity: Identity = identities[key];
    const auth = firebaseAuth();
    await auth.createUser(
        withoutUndefined({
            uid: identity.uid,
            email: identity.email,
            displayName: identity.name,
            password: identity.email ? PASSWORD : undefined,
        }),
    );
    if (identity.claims) await auth.setCustomUserClaims(identity.uid, identity.claims);

    const token = await accessToken(identity.uid);
    tokens.set(key, token);
    return token;
}

/**
 * Define as claims do usuário (criando-o se preciso) e devolve um access token novo, sem cache,
 * porque o token carrega as claims do momento em que foi emitido.
 */
export async function emulatorTokenWithClaims(
    key: IdentityKey,
    claims: Record<string, unknown>,
): Promise<string> {
    const identity: Identity = identities[key];
    const auth = firebaseAuth();
    try {
        await auth.getUser(identity.uid);
    } catch {
        await auth.createUser(
            withoutUndefined({
                uid: identity.uid,
                email: identity.email,
                displayName: identity.name,
                password: PASSWORD,
            }),
        );
    }
    await auth.setCustomUserClaims(identity.uid, claims);
    return accessToken(identity.uid);
}

/** Access token novo da conta existente, com as claims gravadas nela até o momento. */
export const emulatorTokenForUid = (uid: string): Promise<string> => accessToken(uid);

/** Confere a senha no emulador e devolve o access token da conta. */
export async function emulatorTokenWithPassword(email: string, password: string): Promise<string> {
    const { localId } = await signIn(email, password);
    return accessToken(localId);
}

/** ID token do Firebase, que a API não aceita como login. */
export async function emulatorFirebaseIdToken(key: IdentityKey): Promise<string> {
    await emulatorToken(key);
    const identity: Identity = identities[key];
    return (await signIn(identity.email!, PASSWORD)).idToken;
}

/** Access token como o auth o emite, com o que a conta tem no Firebase neste momento. */
async function accessToken(uid: string): Promise<string> {
    const user = await firebaseAuth().getUser(uid);
    return testIssuer.sign({
        sub: `sub-${uid}`,
        firebase_uid: uid,
        firebase_project: process.env.FIREBASE_PROJECT_ID,
        email: user.email,
        email_verified: user.emailVerified,
        name: user.displayName,
        platformRole: user.customClaims?.platformRole,
        kontalMemberships: user.customClaims?.kontalMemberships,
    });
}

/** Grava a senha com o código de redefinição, como a tela do auth faz. */
export async function emulatorDefinePassword(code: string, password: string): Promise<void> {
    const res = await fetch(
        `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=fake-api-key`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ oobCode: code, newPassword: password }),
        },
    );
    if (!res.ok) throw new Error(`Auth Emulator resetPassword falhou: ${res.status}`);
}

async function signIn(email: string, password: string) {
    const res = await fetch(
        `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
    );
    if (!res.ok) throw new Error(`Auth Emulator signInWithPassword falhou: ${res.status}`);
    return (await res.json()) as { idToken: string; localId: string };
}
