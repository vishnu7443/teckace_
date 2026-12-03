import { type EnvIssue, readRuntimeEnv } from '@/config/env';

export interface SupabaseBoundaryStatus {
  configured: boolean;
  appEnv: string;
  supabaseHost: string | null;
  apiBaseUrl: string;
  issues: ReadonlyArray<EnvIssue>;
}

/**
 * Inspects whether the frontend PostgreSQL API boundary has valid public configuration.
 * Never exposes DB connection strings or executes blocking network requests synchronously.
 */
export function inspectSupabaseBoundary(): SupabaseBoundaryStatus {
  const env = readRuntimeEnv();

  if (!env.ok) {
    return {
      configured: false,
      appEnv: 'unconfigured',
      supabaseHost: null,
      apiBaseUrl: '/api',
      issues: env.issues,
    };
  }

  return {
    configured: true,
    appEnv: env.config.appEnv,
    supabaseHost: `PostgreSQL API (${env.config.apiBaseUrl})`,
    apiBaseUrl: env.config.apiBaseUrl,
    issues: [],
  };
}
