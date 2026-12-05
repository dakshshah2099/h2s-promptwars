import { z } from 'zod';

const boolFromEnv = (defaultValue: boolean) =>
  z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? defaultValue : v === 'true'));

const baseEnvSchema = z.object({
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
});

export type AppEnv = z.infer<typeof baseEnvSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return baseEnvSchema.parse(raw);
}
