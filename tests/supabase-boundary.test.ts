import { afterEach, describe, expect, it, vi } from 'vitest';
import * as envModule from '@/config/env';
import {
  createSupabaseBrowserClient,
  getSupabaseClient,
  inspectSupabaseBoundary,
  SupabaseConfigurationError,
} from '@/services/supabase';

describe('PostgreSQL API integration boundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('constructs a typed PostgreSQL API client from valid public config', () => {
    const client = createSupabaseBrowserClient({
      appEnv: 'development',
      appName: 'TEKACE Event Engine',
      apiBaseUrl: '/api',
    });

    expect(client).toBeDefined();
    expect(typeof client.auth.getSession).toBe('function');
    expect(typeof client.rpc).toBe('function');
  });

  it('reports configured default /api boundary safely without making network queries', () => {
    const status = inspectSupabaseBoundary();
    expect(status.configured).toBe(true);
    expect(status.apiBaseUrl).toBe('/api');
    expect(status.supabaseHost).toBe('PostgreSQL API (/api)');
    expect(status.issues).toHaveLength(0);
  });

  it('throws SupabaseConfigurationError and reports unconfigured status when runtime env is invalid', () => {
    vi.spyOn(envModule, 'assertValidEnv').mockImplementation(() => {
      throw new envModule.EnvValidationError([
        { key: 'VITE_DATABASE_URL', message: 'Forbidden DB secret leaked' },
      ]);
    });
    vi.spyOn(envModule, 'readRuntimeEnv').mockReturnValue({
      ok: false,
      issues: [{ key: 'VITE_DATABASE_URL', message: 'Forbidden DB secret leaked' }],
    });

    expect(() => getSupabaseClient()).toThrow(SupabaseConfigurationError);

    const status = inspectSupabaseBoundary();
    expect(status.configured).toBe(false);
    expect(status.supabaseHost).toBeNull();
    expect(status.issues.length).toBeGreaterThan(0);
  });
});
