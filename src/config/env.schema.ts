import { z } from 'zod';

/** Texto opcional em que string vazia equivale a variável ausente. */
const optionalText = z.preprocess(
    value => (value === '' ? undefined : value),
    z.string().min(1).optional(),
);

export const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
        PORT: z.coerce.number().default(3333),

        DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
        PG_POOL_MAX: z.coerce.number().default(10),

        FIREBASE_PROJECT_ID: z.string().min(1, 'FIREBASE_PROJECT_ID is required'),
        FIREBASE_CLIENT_EMAIL: z.string().min(1, 'FIREBASE_CLIENT_EMAIL is required'),
        FIREBASE_PRIVATE_KEY: z.string().min(1, 'FIREBASE_PRIVATE_KEY is required'),

        /** Origens permitidas para CORS, separadas por vírgula. */
        CORS_ALLOWED_ORIGINS: z.string().optional(),

        /** Chave web do Firebase: abre a sessão pelo link pessoal das notificações. */
        FIREBASE_WEB_API_KEY: optionalText,
        /** Chave de serviço do provisionamento por outros sistemas; sem ela a rota fica desativada. */
        PROVISIONING_API_KEY: z.preprocess(
            value => (value === '' ? undefined : value),
            z
                .string()
                .min(32, 'PROVISIONING_API_KEY precisa ter ao menos 32 caracteres')
                .optional(),
        ),

        KONTAL_WEB_URL: z.preprocess(
            value => (value === '' ? undefined : value),
            z.url().optional(),
        ),
        MAILTRAP_API_KEY: optionalText,
        EMAIL_FROM: z.preprocess(value => (value === '' ? undefined : value), z.email().optional()),
        EMAIL_NAME_FROM: optionalText,
        EMAIL_REPLY_TO: z.preprocess(
            value => (value === '' ? undefined : value),
            z.email().optional(),
        ),
        MAILTRAP_INVITATION_TEMPLATE_UUID: z.preprocess(
            value => (value === '' ? undefined : value),
            z.uuid().optional(),
        ),
        MAILTRAP_NOTIFICATION_TEMPLATE_UUID: z.preprocess(
            value => (value === '' ? undefined : value),
            z.uuid().optional(),
        ),
        MAILTRAP_USE_SANDBOX: z
            .enum(['true', 'false'])
            .default('false')
            .transform(value => value === 'true'),
        MAILTRAP_INBOX_ID: z.preprocess(
            value => (value === '' ? undefined : value),
            z.coerce.number().int().positive().optional(),
        ),
        MESSAGING_QUEUE_PREFIX: z
            .string()
            .regex(/^kontal(?:-[a-zA-Z0-9-]+)?$/)
            .default('kontal'),
        REDIS_URL: z.preprocess(
            value => (value === '' ? undefined : value),
            z
                .url()
                .refine(
                    value => ['redis:', 'rediss:'].includes(new URL(value).protocol),
                    'Use redis ou rediss',
                )
                .optional(),
        ),
        API_PUBLIC_URL: z.preprocess(
            value => (value === '' ? undefined : value),
            z.url().optional(),
        ),
        EVOLUTION_API_URL: z.preprocess(
            value => (value === '' ? undefined : value),
            z.url().optional(),
        ),
        EVOLUTION_API_KEY: optionalText,
        EVOLUTION_WEBHOOK_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform(value => value === 'true'),
        EVOLUTION_WEBHOOK_SECRET: z.preprocess(
            value => (value === '' ? undefined : value),
            z.string().min(32).optional(),
        ),
        ENCRYPTION_KEY: z.preprocess(
            value => (value === '' ? undefined : value),
            z
                .string()
                .regex(/^[a-fA-F0-9]{64}$/)
                .optional(),
        ),
        /** Troca o Asaas por um simulador em memória (somente desenvolvimento e testes). */
        ASAAS_SIMULATED: z
            .enum(['true', 'false'])
            .default('false')
            .transform(value => value === 'true'),
        META_APP_ID: optionalText,
        META_APP_SECRET: optionalText,
        META_CONFIG_ID: optionalText,
        META_REDIRECT_URI: optionalText,
        META_GRAPH_VERSION: z
            .string()
            .regex(/^v\d+\.0$/)
            .default('v25.0'),
        WHATSAPP_ROUTER_URL: z.preprocess(
            value => (value === '' ? undefined : value),
            z.url().optional(),
        ),
        WHATSAPP_ROUTING_SECRET: z.preprocess(
            value => (value === '' ? undefined : value),
            z.string().min(32).optional(),
        ),
        CLOUDINARY_CLOUD_NAME: optionalText,
        CLOUDINARY_API_KEY: optionalText,
        CLOUDINARY_API_SECRET: optionalText,
        CLOUDINARY_UPLOAD_PRESET: optionalText,
    })
    .refine(env => !(env.ASAAS_SIMULATED && env.NODE_ENV === 'production'), {
        message: 'ASAAS_SIMULATED não pode ser usada em produção',
        path: ['ASAAS_SIMULATED'],
    })
    .refine(
        env => {
            const defined = [
                env.CLOUDINARY_CLOUD_NAME,
                env.CLOUDINARY_API_KEY,
                env.CLOUDINARY_API_SECRET,
            ].filter(Boolean).length;
            return defined === 0 || defined === 3;
        },
        {
            message:
                'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET devem ser definidas juntas',
            path: ['CLOUDINARY_CLOUD_NAME'],
        },
    );

export type Env = z.infer<typeof envSchema>;
