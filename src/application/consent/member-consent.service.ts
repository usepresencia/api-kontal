import { Inject, Injectable } from '@nestjs/common';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import {
    MEMBER_CONSENT_REPOSITORY,
    type IMemberConsentRepository,
} from '@/domain/consent/member-consent.repository.interface.js';
import {
    canReceiveAsMember,
    type ConsentSource,
    type ConsentStatus,
} from '@/domain/consent/party-consent.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';

/** Pede, registra e consulta o consentimento de WhatsApp dos membros de cada empresa. */
@Injectable()
export class MemberConsentService {
    constructor(
        @Inject(MEMBER_CONSENT_REPOSITORY) private readonly repository: IMemberConsentRepository,
        private readonly sender: WhatsAppSenderService,
    ) {}

    /**
     * Envia o pedido agendado pelo template de consentimento e marca "aguardando".
     * Pula quem não tem telefone, quem já aceitou, quem deixou a empresa e a empresa sem WhatsApp.
     * @throws TemplateFillError template de consentimento ausente ou incompleto
     */
    async deliver(companyId: string, userId: string): Promise<'SENT' | 'SKIPPED'> {
        const context = await this.repository.requestContext(companyId, userId);
        if (!context?.phone || !normalizeWhatsAppPhone(context.phone)) return 'SKIPPED';
        if ((await this.repository.get(companyId, userId)) === 'ACCEPTED') return 'SKIPPED';
        try {
            await this.sender.sendTemplate(companyId, context.phone, 'consent', null, {
                RECIPIENT_NAME: context.name,
                RECIPIENT_PHONE: context.phone,
                OWNER_FIRST_NAME: context.ownerFirstName,
                COMPANY_NAME: context.companyName,
            });
        } catch (error) {
            if (error instanceof DomainError && error.code === ErrorCode.WHATSAPP_UNAVAILABLE)
                return 'SKIPPED';
            throw error;
        }
        await this.repository.set(companyId, userId, 'PENDING', 'SYSTEM');
        return 'SENT';
    }

    /** O telefone mudou: em cada empresa o consentimento volta a desconhecido e o pedido sai de novo. */
    async onPhoneChanged(userId: string): Promise<void> {
        for (const companyId of await this.repository.companiesOf(userId)) {
            await this.repository.set(companyId, userId, 'UNKNOWN', 'SYSTEM');
            await this.repository.enqueueRequest(companyId, userId);
        }
    }

    /** Indica se o membro aceita avisos por WhatsApp na empresa: só a recusa bloqueia. */
    async canReceive(companyId: string, userId: string): Promise<boolean> {
        return canReceiveAsMember(await this.repository.get(companyId, userId));
    }

    membersByPhone(companyId: string, phone: string) {
        return this.repository.membersByPhone(companyId, phone);
    }

    setStatus(companyId: string, userId: string, status: ConsentStatus, source: ConsentSource) {
        return this.repository.set(companyId, userId, status, source);
    }
}
