import { Injectable } from '@nestjs/common';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type { ReminderTiming } from '@/domain/reminders/reminder-rule.js';
import {
    reminderPurpose,
    type CompatibleTemplate,
    type IReminderTemplateCompat,
} from '@/domain/reminders/reminder-template-compat.port.js';
import {
    compatibleTemplate,
    fieldWarnings,
    templateDisplayName,
    type TemplatePurpose,
} from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppTemplateCatalogService } from './whatsapp-template-catalog.service.js';

/** Lista os templates da conexão que servem a um uso, com os avisos de cada um. */
@Injectable()
export class ReminderTemplateCatalogService implements IReminderTemplateCompat {
    constructor(private readonly catalogs: WhatsAppTemplateCatalogService) {}

    compatibleTemplates(companyId: string, timing: ReminderTiming): Promise<CompatibleTemplate[]> {
        return this.compatibleTemplatesFor(companyId, reminderPurpose(timing));
    }

    async compatibleIds(companyId: string, timing: ReminderTiming): Promise<string[]> {
        return (await this.compatibleTemplates(companyId, timing)).map(t => t.id);
    }

    async compatibleIdsFor(companyId: string, purpose: TemplatePurpose): Promise<string[]> {
        return (await this.compatibleTemplatesFor(companyId, purpose)).map(t => t.id);
    }

    async compatibleTemplatesFor(
        companyId: string,
        purpose: TemplatePurpose,
    ): Promise<CompatibleTemplate[]> {
        try {
            const { row, templates } = await this.catalogs.catalog(companyId);
            return templates
                .filter(t => compatibleTemplate(t, purpose, row.provider))
                .map(t => ({
                    id: t.id,
                    name: templateDisplayName(t.name),
                    bodyText: t.bodyText,
                    warnings: fieldWarnings(t, purpose),
                }));
        } catch (error) {
            if (error instanceof DomainError && error.code === ErrorCode.WHATSAPP_UNAVAILABLE)
                return [];
            throw error;
        }
    }
}
