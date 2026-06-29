/**
 * T007 — Env schema validation (no external dep — plain TS, NestJS ConfigModule validate hook)
 * Called via ConfigModule.forRoot({ validate: validateEnv }) in app.module.ts or calling.module.ts
 */

export interface AppEnv {
  DATABASE_URL?: string;
  JWT_SECRET: string;
  PORT: string;
  VAPI_API_KEY?: string;
  VAPI_WEBHOOK_SECRET?: string;
  VICIDIAL_URL?: string;
  REDIS_URL?: string;
  AMI_URL?: string;
  FRONTEND_URL: string;
}

const REQUIRED_KEYS: (keyof AppEnv)[] = ['JWT_SECRET'];

const DEFAULTS: Partial<AppEnv> = {
  PORT: '3001',
  FRONTEND_URL: 'http://localhost:3000',
};

/**
 * Validate and coerce environment variables.
 * Throws a descriptive Error on missing required keys.
 * Pass as the `validate` option to NestJS ConfigModule.forRoot().
 */
export function validateEnv(config: Record<string, unknown>): AppEnv {
  const merged: Record<string, unknown> = { ...DEFAULTS, ...config };

  const missing: string[] = [];

  for (const key of REQUIRED_KEYS) {
    const value = merged[key];
    if (value === undefined || value === null || value === '') {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `[Config] Missing required environment variable(s): ${missing.join(', ')}.\n` +
        'Copy .env.example to .env and fill in the required values.',
    );
  }

  return merged as unknown as AppEnv;
}
