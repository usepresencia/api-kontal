import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { PayLinkService } from '@/application/asaas/pay-link.service.js';
import { Public } from '@/infrastructure/auth/public.decorator.js';
import { ZodValidationPipe } from '@/presentation/pipes/zod-validation.pipe.js';

const chooseSchema = z.strictObject({ method: z.enum(['PIX', 'BOLETO', 'CREDIT_CARD']) });

/** Link de pagamento enviado ao cliente: não exige login, só o token. */
@Controller('public/pay')
@Public()
export class PayLinkController {
    constructor(private readonly payLink: PayLinkService) {}

    @Get(':token') resolve(@Param('token') token: string) {
        return this.payLink.resolve(token);
    }

    @Post(':token/method') @HttpCode(200) choose(
        @Param('token') token: string,
        @Body(new ZodValidationPipe(chooseSchema)) body: z.infer<typeof chooseSchema>,
    ) {
        return this.payLink.choose(token, body.method);
    }
}
