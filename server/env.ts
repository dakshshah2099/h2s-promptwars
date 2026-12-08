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
    DATA_FILE_PATH: z.string().min(1).default('./data/medpulse.db'),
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
    SMTP_HOST: z.string().default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().positive().default(465),
    SMTP_SECURE: boolFromEnv(true),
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

    // Multi-provider LLM router (LiteLLM / OpenAI-compatible)
    AI_ENABLED: boolFromEnv(true),
    LLM_BASE_URL: z.string().url().default('http://localhost:4000/v1'),
    LLM_API_KEY: z.string().default(''),
    LLM_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),
    LLM_FALLBACK_MODEL: z.string().default('openai/gpt-oss-20b'),
    LLM_STT_MODEL: z.string().min(1).default('whisper-large-v3-turbo'),
    LLM_STT_FALLBACK_MODEL: z.string().default('whisper-large-v3'),
    LLM_TTS_MODEL: z.string().min(1).default('canopylabs/orpheus-v1-english'),
    LLM_TTS_VOICE: z.string().min(1).default('diana'),
    GEMINI_API_KEY: z.string().default(''),
    GEMINI_LIVE_MODEL: z.string().min(1).default('gemini-2.0-flash-exp'),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),

    // Phase 2: External ERP/POS integration & outbound critical alerts
    INTEGRATION_API_KEY: z.string().default(''),
    ALERT_WEBHOOK_URL: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
      .pipe(z.string().url().optional()),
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
      'SMTP_USER',
      'SMTP_PASS',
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
