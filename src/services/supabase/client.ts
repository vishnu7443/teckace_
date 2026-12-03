import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { assertValidEnv, EnvValidationError, type PublicEnvConfig } from '@/config/env';
import { createPgBackendClient, type PgBackendClient } from '@/services/api/pgApiClient';
import type { Database } from '@/types';

export type TypedSupabaseClient = PgBackendClient;
export type TypedLegacySupabaseClient = SupabaseClient<Database>;

export class SupabaseConfigurationError extends Error {
  public constructor(
    message: string,
    public readonly causeError?: unknown,
  ) {
    super(message);
    this.name = 'SupabaseConfigurationError';
  }
}

let cachedClient: TypedSupabaseClient | null = null;

/**
 * Instantiates the frontend backend client strictly from validated public config,
 * routing auth and PostgreSQL RPC calls to the standalone `/api` PostgreSQL server
 * (with zero DB credentials or `service_role` keys exposed to browser code).
 */
export function createSupabaseBrowserClient(config: PublicEnvConfig): TypedSupabaseClient {
  return createPgBackendClient(config.apiBaseUrl);
}

/**
 * Optional legacy direct Supabase typed client factory retained purely for
 * static database schema integration type checks.
 */
export function createLegacySupabaseSchemaClient(
  url: string,
  anonKey: string,
): TypedLegacySupabaseClient {
  return createClient<Database>(url, anonKey);
}

/**
 * Returns the centralized singleton PostgreSQL API client.
 */
export function getSupabaseClient(): TypedSupabaseClient {
  if (cachedClient) {
    return cachedClient;
  }

  try {
    const config = assertValidEnv();
    cachedClient = createSupabaseBrowserClient(config);
    return cachedClient;
  } catch (error) {
    if (error instanceof EnvValidationError) {
      throw new SupabaseConfigurationError(error.message, error);
    }
    throw new SupabaseConfigurationError('Failed to initialize backend API client.', error);
  }
}

export function resetSupabaseClientForTests(): void {
  cachedClient = null;
}
