import { Module } from '@nestjs/common';
import { EMAIL_TRANSPORT } from '@/domain/email/email-transport.interface.js';
import { MailtrapEmailTransport } from './mailtrap-email.transport.js';
@Module({
    providers: [{ provide: EMAIL_TRANSPORT, useClass: MailtrapEmailTransport }],
    exports: [EMAIL_TRANSPORT],
})
export class EmailModule {}
