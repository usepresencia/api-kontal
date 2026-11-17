import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailtrapClient } from 'mailtrap';
import type { Env } from '@/config/env.schema.js';
import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import type {
    IEmailTransport,
    TransactionalEmail,
} from '@/domain/email/email-transport.interface.js';

@Injectable()
export class MailtrapEmailTransport implements IEmailTransport {
    constructor(private readonly config: ConfigService<Env, true>) {}

    assertReady(): void {
        const c = this.config;
        if (
            !c.get('MAILTRAP_API_KEY', { infer: true }) ||
            !c.get('EMAIL_FROM', { infer: true }) ||
            !c.get('EMAIL_NAME_FROM', { infer: true }) ||
            !c.get('KONTAL_WEB_URL', { infer: true }) ||
            (c.get('MAILTRAP_USE_SANDBOX', { infer: true }) &&
                !c.get('MAILTRAP_INBOX_ID', { infer: true }))
        ) {
            throw new DomainError(
                ErrorCode.EMAIL_NOT_CONFIGURED,
                'O envio de convites ainda não está configurado.',
            );
        }
    }

    async send(message: TransactionalEmail): Promise<void> {
        this.assertReady();
        const c = this.config;
        const client = new MailtrapClient({
            token: c.get('MAILTRAP_API_KEY', { infer: true })!,
            sandbox: c.get('MAILTRAP_USE_SANDBOX', { infer: true }),
            testInboxId: c.get('MAILTRAP_INBOX_ID', { infer: true }),
        });
        const template =
            message.category === 'notification'
                ? c.get('MAILTRAP_NOTIFICATION_TEMPLATE_UUID', { infer: true })
                : c.get('MAILTRAP_INVITATION_TEMPLATE_UUID', { infer: true });
        const replyTo = c.get('EMAIL_REPLY_TO', { infer: true });
        const response = await client.send({
            from: {
                email: c.get('EMAIL_FROM', { infer: true })!,
                name: c.get('EMAIL_NAME_FROM', { infer: true })!,
            },
            to: [{ email: message.to }],
            ...(replyTo ? { reply_to: { email: replyTo } } : {}),
            ...(message.headers ? { headers: message.headers } : {}),
            ...(template
                ? { template_uuid: template, template_variables: message.variables }
                : { subject: message.subject, text: message.text }),
        });
        if (!response.success) throw new Error('Mailtrap rejected email');
    }
}
