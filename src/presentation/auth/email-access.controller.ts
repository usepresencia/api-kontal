import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { EmailAccessService } from '@/application/auth/email-access.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const input = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

@Controller('public/email-access')
@Public()
export class EmailAccessController {
    constructor(private readonly access: EmailAccessService) {}

    @Post('session')
    @HttpCode(200)
    session(@Body(new ZodValidationPipe(input)) body: z.infer<typeof input>) {
        return this.access.session(body.token);
    }
}
