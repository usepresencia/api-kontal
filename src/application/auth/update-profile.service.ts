import { Inject, Injectable } from '@nestjs/common';
import { MemberConsentService } from '@/application/consent/member-consent.service.js';
import type {
    IUserRepository,
    UserProfileData,
} from '@/domain/repositories/user.repository.interface.js';
import { normalizeWhatsAppPhone } from '@/domain/whatsapp/whatsapp.ports.js';
import { USER_REPOSITORY } from '@/infrastructure/persistence/persistence.tokens.js';

@Injectable()
export class UpdateProfileService {
    constructor(
        @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
        private readonly memberConsents: MemberConsentService,
    ) {}

    /**
     * Atualiza nome e telefone do usuário autenticado; um telefone novo pede o consentimento
     * de WhatsApp de novo em cada empresa. O identificador vem da sessão, nunca do corpo.
     */
    async execute(userId: string, data: UserProfileData, previousPhone: string | null) {
        const updated = await this.users.updateProfile(userId, data);
        const phone = normalizeWhatsAppPhone(data.phone);
        if (phone && phone !== normalizeWhatsAppPhone(previousPhone))
            await this.memberConsents.onPhoneChanged(userId);
        return updated;
    }
}
