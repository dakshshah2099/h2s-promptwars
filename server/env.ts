import { z } from 'zod';

const boolFromEnv = (defaultValue: boolean) =>
  z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? defaultValue : v === 'true'));

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    APP_URL: z.string().url().default('http://localhost:5173'),
    DATA_FILE_PATH: z.string().min(1).default('./data/store.json'),
    AUTO_MIGRATE: boolFromEnv(true),
    AUTO_SEED: boolFromEnv(true),
    DEFAULT_SCENARIO: z
      .enum(['classic-3-facility', 'regional-6-facility'])
      .default('classic-3-facility'),
    AUTH_MODE: z.enum(['demo', 'prod']).default('demo'),
    SESSION_SECRET: z
      .string()
      .min(8, 'SESSION_SECRET must be at least 8 characters')
      .default('dev-local-session-secret-change-in-production'),

    // Prod auth vars (validated strictly only when AUTH_MODE=prod)
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_SECURE: boolFromEnv(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    OTP_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_REDIRECT_URI: z.string().optional(),

    PROD_DIRECTOR_EMAILS: z.string().default(''),
    PROD_OFFICER_EMAILS: z.string().default(''),
    PROD_DEFAULT_ROLE: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']).default('PHARMACIST'),
  })
  .superRefine((data, ctx) => {
    if (data.AUTH_MODE !== 'prod') return;

    if (
      data.SESSION_SECRET === 'dev-local-session-secret-change-in-production' ||
      data.SESSION_SECRET.length < 16
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET must be a custom secret (>= 16 chars) in AUTH_MODE=prod',
      });
    }

    const requiredProdKeys: Array<keyof typeof data> = [
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASS',
      'SMTP_FROM',
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'GOOGLE_REDIRECT_URI',
    ];
    for (const key of requiredProdKeys) {
      const val = data[key];
      if (val === undefined || val === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${String(key)} is required when AUTH_MODE=prod`,
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(raw);
}
