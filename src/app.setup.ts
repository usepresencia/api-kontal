import { json, type Request, type Response, type NextFunction } from 'express';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { buildCorsOptions, parseCorsOrigins } from '@/config/cors.config.js';
import type { Env } from '@/config/env.schema.js';
import { correlationIdMiddleware } from '@/infrastructure/logging/correlation-id.js';
import { ErrorLogWriter } from '@/infrastructure/logging/error-log.writer.js';
import { GlobalExceptionFilter } from '@/presentation/filters/global-exception.filter.js';

/** Aplica middleware de correlação, prefixo `api/v1`, CORS e filtro global. */
export function configureApp(app: NestExpressApplication): void {
    const config = app.get<ConfigService<Env, true>>(ConfigService);

    app.use(correlationIdMiddleware);
    // Aceita o envelope base64 do logo (2 MB) só no upload, com parser próprio.
    const parseLogo = json({ limit: '3mb' });
    app.use('/api/v1/company/logo/upload', (req: Request, res: Response, next: NextFunction) =>
        parseLogo(req, res, next),
    );
    const parseWebhook = json({
        limit: '256kb',
        verify: (req: Request & { rawBody?: Buffer }, _res, bytes: Buffer) => {
            req.rawBody = Buffer.from(bytes);
        },
    });
    app.use('/api/v1/webhooks/whatsapp/meta', (req: Request, res: Response, next: NextFunction) =>
        parseWebhook(req, res, next),
    );
    app.setGlobalPrefix('api/v1');
    app.enableCors(
        buildCorsOptions(parseCorsOrigins(config.get('CORS_ALLOWED_ORIGINS', { infer: true }))),
    );
    app.useGlobalFilters(new GlobalExceptionFilter(app.get(ErrorLogWriter)));
}
