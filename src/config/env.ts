import { z } from 'zod';
import type { AppEnvironment } from '@/types';

const FORBIDDEN_FRONTEND_KEY_PATTERNS = [
  /SERVICE_ROLE/i,
  /DB_URL/i,
  /DATABASE_URL/i,
  /POSTGRES/i,
  /SECRET/i,
  /PASSWORD/i,
] as const;

const EnvSchema = z.object({
  VITE_APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  VITE_APP_NAME: z.string().trim().min(1).max(80).default('TEKACE Event Engine'),
  VITE_API_BASE_URL: z
    .string()
    .trim()
    .default('/api')
    .refine(
      (val) => val.startsWith('/') || val.startsWith('http://') || val.startsWith('https://'),
      'VITE_API_BASE_URL must start with /, http://, or https://.',
    ),
});

export interface PublicEnvConfig {
  appEnv: AppEnvironment;
  appName: string;
  apiBaseUrl: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

export interface EnvIssue {
  key: string;
  message: string;
}

export type EnvParseResult =
  { ok: true; config: PublicEnvConfig } | { ok: false; issues: Array<EnvIssue> };

export class EnvValidationError extends Error {
  public readonly issues: ReadonlyArray<EnvIssue>;

  public constructor(issues: ReadonlyArray<EnvIssue>) {
    const summary = issues.map((issue) => `${issue.key}: ${issue.message}`).join('; ');
    super(`Environment configuration invalid — ${summary}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/**
 * Validates raw environment mappings against public frontend rules.
 * Blocks server DB connection strings (`VITE_DATABASE_URL`, `VITE_DB_URL`,
 * `VITE_POSTGRES_*`, secrets) from ever entering browser code.
 */
export function parseEnv(rawEnv: Record<string, unknown>): EnvParseResult {
  const issues: Array<EnvIssue> = [];

  for (const key of Object.keys(rawEnv)) {
    if (!key.startsWith('VITE_')) {
      continue;
    }

    const isForbidden = FORBIDDEN_FRONTEND_KEY_PATTERNS.some((pattern) => pattern.test(key));
    const value = rawEnv[key];
    if (isForbidden && typeof value === 'string' && value.trim().length > 0) {
      issues.push({
        key,
        message:
          'Forbidden database/server secret exposed via VITE_ prefix. Remove from frontend env.',
      });
    }
  }

  const parsed = EnvSchema.safeParse({
    VITE_APP_ENV: rawEnv.VITE_APP_ENV,
    VITE_APP_NAME: rawEnv.VITE_APP_NAME,
    VITE_API_BASE_URL: rawEnv.VITE_API_BASE_URL,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'ENV');
      issues.push({ key, message: issue.message });
    }
  }

  if (issues.length > 0 || !parsed.success) {
    return { ok: false, issues };
  }

  const normalizedBase = parsed.data.VITE_API_BASE_URL.replace(/\/+$/, '') || '/api';

  return {
    ok: true,
    config: {
      appEnv: parsed.data.VITE_APP_ENV,
      appName: parsed.data.VITE_APP_NAME,
      apiBaseUrl: normalizedBase,
    },
  };
}

export function readRuntimeEnv(): EnvParseResult {
  return parseEnv(import.meta.env);
}

export function assertValidEnv(rawEnv: Record<string, unknown> = import.meta.env): PublicEnvConfig {
  const result = parseEnv(rawEnv);
  if (!result.ok) {
    throw new EnvValidationError(result.issues);
  }
  return result.config;
}
