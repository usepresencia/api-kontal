import { ReminderTemplateCatalogService } from '@/application/whatsapp/reminder-template-catalog.service.js';
import { REMINDER_TEMPLATE_COMPAT } from '@/domain/reminders/reminder-template-compat.port.js';
import { WhatsAppAutoRepliesService } from '@/application/whatsapp/whatsapp-auto-replies.service.js';
import { WhatsAppAutoRepliesController } from './whatsapp-auto-replies.controller.js';
import { ConsentModule } from '@/presentation/consent/consent.module.js';
import { WhatsAppDefaultTemplatesService } from '@/application/whatsapp/whatsapp-default-templates.service.js';
import { WHATSAPP_AUTO_REPLY_REPOSITORY } from '@/domain/whatsapp/whatsapp-auto-reply.repository.interface.js';
import { WhatsAppAutoReplyPrismaRepository } from '@/infrastructure/persistence/whatsapp-auto-reply.prisma.repository.js';
import { CREDENTIAL_CIPHER } from '@/domain/whatsapp/credential-cipher.port.js';
import { WhatsAppConversationService } from '@/application/whatsapp/whatsapp-conversation.service.js';
import { WHATSAPP_MESSAGE_REPOSITORY } from '@/domain/whatsapp/whatsapp-message.js';
import { WhatsAppMessagePrismaRepository } from '@/infrastructure/persistence/whatsapp-message.prisma.repository.js';
import { WhatsAppConversationController } from './whatsapp-conversation.controller.js';
import { WhatsAppTemplateCatalogService } from '@/application/whatsapp/whatsapp-template-catalog.service.js';
import { WhatsAppTemplateDeliveryService } from '@/application/whatsapp/whatsapp-template-delivery.service.js';
import { WhatsAppTemplatesService } from '@/application/whatsapp/whatsapp-templates.service.js';
import { WHATSAPP_TEMPLATE_REPOSITORY } from '@/domain/whatsapp/whatsapp-template.js';
import { WhatsAppTemplatePrismaRepository } from '@/infrastructure/persistence/whatsapp-template.prisma.repository.js';
import { WhatsAppTemplatesController } from './whatsapp-templates.controller.js';
import { forwardRef, Module } from '@nestjs/common';
import { WhatsAppSenderService } from '@/application/whatsapp/whatsapp-sender.service.js';
import { WhatsAppEvolutionService } from '@/application/whatsapp/whatsapp-evolution.service.js';
import { WhatsAppMetaService } from '@/application/whatsapp/whatsapp-meta.service.js';
import { WhatsAppOptionsService } from '@/application/whatsapp/whatsapp-options.service.js';
import { WhatsAppService } from '@/application/whatsapp/whatsapp.service.js';
import {
    WHATSAPP_REPOSITORY,
    EVOLUTION_CLIENT,
    META_CLIENT,
    WHATSAPP_ROUTER,
} from '@/domain/whatsapp/whatsapp.ports.js';
import { WhatsAppPrismaRepository } from '@/infrastructure/persistence/whatsapp.prisma.repository.js';
import { CredentialCipher } from '@/infrastructure/whatsapp/credential-cipher.js';
import { EvolutionClient } from '@/infrastructure/whatsapp/evolution.client.js';
import { MetaClient } from '@/infrastructure/whatsapp/meta.client.js';
import { ProductRouterClient } from '@/infrastructure/whatsapp/product-router.client.js';
import { WhatsAppController } from './whatsapp.controller.js';
import { WhatsAppWebhooksController } from './whatsapp-webhooks.controller.js';
@Module({
    imports: [forwardRef(() => ConsentModule)],
    controllers: [
        WhatsAppAutoRepliesController,
        WhatsAppTemplatesController,
        WhatsAppController,
        WhatsAppConversationController,
        WhatsAppWebhooksController,
    ],
    providers: [
        WhatsAppTemplateCatalogService,
        WhatsAppTemplatesService,
        WhatsAppDefaultTemplatesService,
        WhatsAppAutoRepliesService,
        ReminderTemplateCatalogService,
        { provide: REMINDER_TEMPLATE_COMPAT, useExisting: ReminderTemplateCatalogService },
        { provide: WHATSAPP_AUTO_REPLY_REPOSITORY, useClass: WhatsAppAutoReplyPrismaRepository },
        WhatsAppTemplateDeliveryService,
        { provide: WHATSAPP_TEMPLATE_REPOSITORY, useClass: WhatsAppTemplatePrismaRepository },
        WhatsAppService,
        WhatsAppEvolutionService,
        WhatsAppMetaService,
        WhatsAppOptionsService,
        WhatsAppConversationService,
        { provide: WHATSAPP_MESSAGE_REPOSITORY, useClass: WhatsAppMessagePrismaRepository },
        WhatsAppSenderService,
        { provide: CREDENTIAL_CIPHER, useClass: CredentialCipher },
        { provide: WHATSAPP_REPOSITORY, useClass: WhatsAppPrismaRepository },
        { provide: EVOLUTION_CLIENT, useClass: EvolutionClient },
        { provide: META_CLIENT, useClass: MetaClient },
        { provide: WHATSAPP_ROUTER, useClass: ProductRouterClient },
    ],
    exports: [
        WhatsAppSenderService,
        WhatsAppDefaultTemplatesService,
        WHATSAPP_AUTO_REPLY_REPOSITORY,
        REMINDER_TEMPLATE_COMPAT,
    ],
})
export class WhatsAppModule {}
