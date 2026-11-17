import { Inject, Injectable, Logger } from '@nestjs/common';
import {
    PARTY_CONSENT_REPOSITORY,
    type IPartyConsentRepository,
} from '@/domain/consent/party-consent.repository.interface.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { PartyConsentService } from './party-consent.service.js';

const MAX_REQUESTS_PER_DAY = 3;
const DAY_MS = 86_400_000;

/** Agenda e envia o pedido de consentimento de WhatsApp à contraparte. */
@Injectable()
export class ConsentRequestService {
    private readonly logger = new Logger(ConsentRequestService.name);

    constructor(
        @Inject(PARTY_CONSENT_REPOSITORY) private readonly repository: IPartyConsentRepository,
        private readonly consent: PartyConsentService,
        private readonly sender: WhatsAppSenderService,
    ) {}

    /**
     * Agenda o pedido de consentimento da contraparte na fila de entregas. Pula (sem erro)
     * fornecedor, telefone ausente ou inválido e quem já aceitou.
     * @throws DomainError NOT_FOUND, CONFLICT (limite de pedidos em 24 horas)
     */
    async request(companyId: string, partyId: string): Promise<'QUEUED' | 'SKIPPED'> {
        const context = await this.repository.requestContext(companyId, partyId);
        if (!context) throw new DomainError(ErrorCode.NOT_FOUND, 'Cadastro não encontrado.');
        if (context.kind === 'SUPPLIER' || !normalizeWhatsAppPhone(context.phone)) return 'SKIPPED';
        const current = await this.repository.get(partyId, 'WHATSAPP');
        if (current?.status === 'ACCEPTED') return 'SKIPPED';
        const since = new Date(Date.now() - DAY_MS);
        if ((await this.repository.requestsSince(partyId, since)) >= MAX_REQUESTS_PER_DAY)
            throw new DomainError(
                ErrorCode.CONFLICT,
                'Limite de pedidos atingido. Tente novamente amanhã.',
            );
        await this.repository.recordRequest(partyId);
        await this.repository.enqueueRequest(companyId, partyId);
        return 'QUEUED';
    }

    /**
     * Envia o pedido agendado pelo template de consentimento e marca "aguardando".
     * Pula quem aceitou enquanto esperava, quem ficou sem telefone e a empresa sem WhatsApp.
     * @throws TemplateFillError template de consentimento ausente ou incompleto
     */
    async deliver(companyId: string, partyId: string): Promise<'SENT' | 'SKIPPED'> {
        const context = await this.repository.requestContext(companyId, partyId);
        if (!context || !normalizeWhatsAppPhone(context.phone)) return 'SKIPPED';
        const current = await this.repository.get(partyId, 'WHATSAPP');
        if (current?.status === 'ACCEPTED') return 'SKIPPED';
        try {
            await this.sender.sendTemplate(companyId, context.phone, 'consent', null, {
                RECIPIENT_NAME: context.partyName,
                RECIPIENT_PHONE: context.phone,
                OWNER_FIRST_NAME: context.ownerFirstName,
                COMPANY_NAME: context.companyName,
            });
        } catch (error) {
            if (error instanceof DomainError && error.code === ErrorCode.WHATSAPP_UNAVAILABLE)
                return 'SKIPPED';
            throw error;
        }
        await this.consent.setStatus({
            partyId,
            channel: 'WHATSAPP',
            status: 'PENDING',
            source: 'SYSTEM',
        });
        return 'SENT';
    }

    /** O telefone mudou: o consentimento anterior não vale para o novo número. */
    async onPhoneChanged(companyId: string, partyId: string): Promise<void> {
        await this.consent.setStatus({
            partyId,
            channel: 'WHATSAPP',
            status: 'UNKNOWN',
            source: 'SYSTEM',
        });
        await this.request(companyId, partyId);
    }

    /** Ao cadastrar uma contraparte; nunca interrompe o cadastro. */
    async afterCreate(companyId: string, partyId: string): Promise<void> {
        await this.request(companyId, partyId).catch(() => this.warn());
    }

    /** Ao atualizar uma contraparte; só age quando o telefone mudou. */
    async afterUpdate(
        companyId: string,
        partyId: string,
        previousPhone: string,
        phone: string,
    ): Promise<void> {
        if (normalizeWhatsAppPhone(previousPhone) === normalizeWhatsAppPhone(phone)) return;
        await this.onPhoneChanged(companyId, partyId).catch(() => this.warn());
    }

    private warn() {
        this.logger.warn('Não foi possível enviar o pedido de consentimento.');
    }
}
