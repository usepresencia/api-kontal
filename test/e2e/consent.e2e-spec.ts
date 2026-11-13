import { PartyConsentService } from '@/application/consent/party-consent.service.js';
import { bearer, useTestApp } from '@test/e2e/support/app.js';
import { seedLedger } from '@test/e2e/support/ledger-fixtures.js';

vi.hoisted(() =>
    Object.assign(process.env, {
        KONTAL_WEB_URL: 'https://app.kontal.test',
        API_PUBLIC_URL: 'https://api.kontal.test/api/v1',
        ENCRYPTION_KEY: 'b'.repeat(64),
    }),
);

const { api, db, resolve } = useTestApp();
let seed: Awaited<ReturnType<typeof seedLedger>>;
const asAdmin = async () => ({ ...(await bearer('admin')), 'X-Tenant-Id': seed.company.id });

beforeEach(async () => {
    seed = await seedLedger(db());
});

describe('consentimento no cadastro da contraparte', () => {
    it('mostra e-mail ativo e WhatsApp desconhecido por padrão', async () => {
        const { body } = await api()
            .get(`/api/v1/parties/${seed.party.id}/consent`)
            .set(await asAdmin())
            .expect(200);
        expect(body.email).toMatchObject({ status: 'ACCEPTED', source: 'SYSTEM' });
        expect(body.whatsapp).toMatchObject({ status: 'UNKNOWN', source: 'SYSTEM' });
    });

    it('o dono liga o WhatsApp e fica registrado como ativado pelo dono', async () => {
        const headers = await asAdmin();
        await api()
            .put(`/api/v1/parties/${seed.party.id}/consent`)
            .set(headers)
            .send({ email: true, whatsapp: true })
            .expect(204);
        const { body } = await api().get(`/api/v1/parties/${seed.party.id}/consent`).set(headers);
        expect(body.whatsapp).toMatchObject({ status: 'ACCEPTED', source: 'OWNER' });
        const row = await db().partyConsent.findUniqueOrThrow({
            where: { partyId_channel: { partyId: seed.party.id, channel: 'WHATSAPP' } },
        });
        expect(row.actorUserId).not.toBeNull();
    });

    it('reativar quem se descadastrou exige confirmação', async () => {
        await db().partyConsent.create({
            data: {
                partyId: seed.party.id,
                channel: 'EMAIL',
                status: 'OPTED_OUT',
                source: 'LINK',
            },
        });
        const headers = await asAdmin();
        const url = `/api/v1/parties/${seed.party.id}/consent`;
        const refused = await api()
            .put(url)
            .set(headers)
            .send({ email: true, whatsapp: false })
            .expect(409);
        expect(refused.body.message).toContain('Reativar mesmo assim?');
        await api()
            .put(url)
            .set(headers)
            .send({ email: true, whatsapp: false, confirmOverride: true })
            .expect(204);
        const row = await db().partyConsent.findUniqueOrThrow({
            where: { partyId_channel: { partyId: seed.party.id, channel: 'EMAIL' } },
        });
        expect(row).toMatchObject({ status: 'ACCEPTED', source: 'OWNER' });
    });

    it('não lê nem altera o consentimento de outra empresa', async () => {
        const other = await seedLedger(db(), { name: 'Outra' });
        await api()
            .get(`/api/v1/parties/${other.party.id}/consent`)
            .set(await asAdmin())
            .expect(404);
        await api()
            .put(`/api/v1/parties/${other.party.id}/consent`)
            .set(await asAdmin())
            .send({ email: false, whatsapp: false })
            .expect(404);
    });

    it('exige autenticação', async () => {
        await api()
            .get(`/api/v1/parties/${seed.party.id}/consent`)
            .set('X-Tenant-Id', seed.company.id)
            .expect(401);
    });
});

describe('descadastro de e-mail por link', () => {
    const tokenOf = () =>
        resolve(PartyConsentService)
            .unsubscribeLinks(seed.party.id, seed.company.id)
            .page.split('token=')[1];

    it('descreve o link e descadastra sem login', async () => {
        const token = tokenOf();
        const described = await api()
            .get(`/api/v1/public/consent/unsubscribe/${token}`)
            .expect(200);
        expect(described.body.partyName).toBe(seed.party.name);
        await api().post(`/api/v1/public/consent/unsubscribe/${token}`).expect(204);
        const row = await db().partyConsent.findUniqueOrThrow({
            where: { partyId_channel: { partyId: seed.party.id, channel: 'EMAIL' } },
        });
        expect(row).toMatchObject({ status: 'OPTED_OUT', source: 'LINK', actorUserId: null });
    });

    it('descadastrar duas vezes continua funcionando', async () => {
        const token = tokenOf();
        await api().post(`/api/v1/public/consent/unsubscribe/${token}`).expect(204);
        await api().post(`/api/v1/public/consent/unsubscribe/${token}`).expect(204);
    });

    it('recusa token adulterado sem gravar nada', async () => {
        const token = tokenOf();
        const [payload] = token.split('.');
        await api()
            .post(`/api/v1/public/consent/unsubscribe/${payload}.${'0'.repeat(43)}`)
            .expect(400);
        await api().post('/api/v1/public/consent/unsubscribe/lixo').expect(400);
        expect(await db().partyConsent.count({ where: { partyId: seed.party.id } })).toBe(0);
    });
});
