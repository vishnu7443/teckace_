import { describe, expect, it } from 'vitest';
import { assertValidEnv, EnvValidationError, parseEnv } from '@/config/env';

describe('Environment validation (src/config/env.ts)', () => {
  it('accepts zero-config defaults and custom PostgreSQL API environment configuration', () => {
    const defaultResult = parseEnv({});
    expect(defaultResult.ok).toBe(true);
    if (defaultResult.ok) {
      expect(defaultResult.config).toEqual({
        appEnv: 'development',
        appName: 'TEKACE Event Engine',
        apiBaseUrl: '/api',
      });
    }

    const customResult = parseEnv({
      VITE_APP_ENV: 'staging',
      VITE_APP_NAME: 'TEKACE Event Engine',
      VITE_API_BASE_URL: 'https://api.tekace.edu/pg/',
    });

    expect(customResult.ok).toBe(true);
    if (customResult.ok) {
      expect(customResult.config).toEqual({
        appEnv: 'staging',
        appName: 'TEKACE Event Engine',
        apiBaseUrl: 'https://api.tekace.edu/pg',
      });
    }
  });

  it('rejects malformed VITE_API_BASE_URL schemes or invalid paths', () => {
    const invalidProto = parseEnv({
      VITE_API_BASE_URL: 'ftp://example.tekace.edu',
    });
    expect(invalidProto.ok).toBe(false);
    if (!invalidProto.ok) {
      expect(invalidProto.issues.some((issue) => issue.key === 'VITE_API_BASE_URL')).toBe(true);
    }

    const invalidRelative = parseEnv({
      VITE_API_BASE_URL: 'api-without-leading-slash',
    });
    expect(invalidRelative.ok).toBe(false);
    if (!invalidRelative.ok) {
      expect(invalidRelative.issues.some((issue) => issue.key === 'VITE_API_BASE_URL')).toBe(true);
    }
  });

  it('blocks server DB credentials and secrets prefixed with VITE_ from entering frontend config', () => {
    const leaked = parseEnv({
      VITE_API_BASE_URL: '/api',
      VITE_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_do_not_expose_to_browser',
      VITE_DB_URL: 'postgresql://postgres:secret@localhost:5432/postgres',
      VITE_DATABASE_URL: 'postgresql://tekace:secret@localhost:5432/tekace',
      VITE_POSTGRES_PASSWORD: 'do-not-leak-password',
    });

    expect(leaked.ok).toBe(false);
    if (!leaked.ok) {
      const keys = leaked.issues.map((issue) => issue.key);
      expect(keys).toContain('VITE_SUPABASE_SERVICE_ROLE_KEY');
      expect(keys).toContain('VITE_DB_URL');
      expect(keys).toContain('VITE_DATABASE_URL');
      expect(keys).toContain('VITE_POSTGRES_PASSWORD');
    }
  });

  it('throws EnvValidationError from assertValidEnv when config is invalid', () => {
    expect(() =>
      assertValidEnv({
        VITE_API_BASE_URL: 'ftp://invalid-scheme',
      }),
    ).toThrow(EnvValidationError);
  });
});
